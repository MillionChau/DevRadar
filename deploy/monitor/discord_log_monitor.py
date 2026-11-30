"""
DevRadar Security, Health & Log Monitor -> Discord Webhook (Embeds).
Zero external dependencies (pure Python 3 stdlib over /var/run/docker.sock).
"""
import http.client
import json
import os
import re
import socket
import time
import urllib.request
from collections import defaultdict, deque
from datetime import datetime, timezone

DOCKER_SOCK = "/var/run/docker.sock"
DISCORD_WEBHOOK_URL = os.getenv("DISCORD_WEBHOOK_URL", "").strip()
POLL_INTERVAL = int(os.getenv("MONITOR_POLL_INTERVAL", "30"))
DEPLOY_HOSTNAME = os.getenv("DEPLOY_HOSTNAME", "devradar-prod")
SELF_NAME = "devradar-log-monitor"
IGNORE_CONTAINERS = {SELF_NAME, "devradar-minio-init"}

# Ngưỡng cảnh báo bảo mật trong cửa sổ trượt (giây)
WINDOW_SECONDS = int(os.getenv("SECURITY_WINDOW_SECONDS", "60"))
AUTH_FAIL_THRESHOLD = int(os.getenv("AUTH_FAIL_THRESHOLD", "5"))
RATE_LIMIT_THRESHOLD = int(os.getenv("RATE_LIMIT_THRESHOLD", "10"))
PROBE_THRESHOLD = int(os.getenv("PROBE_THRESHOLD", "3"))

COLOR_CRITICAL = 0xE74C3C
COLOR_WARNING = 0xE67E22
COLOR_RECOVERY = 0x2ECC71

ERROR_PATTERN = re.compile(
    r"(ALL GitHub tokens|RATE_LIMITED|EXPIRED \(401|Unhandled exception|UNHANDLED_EXCEPTION|"
    r"\bFATAL\b|\bCRITICAL\b|\[ERROR\]|fail:|crit:)",
    re.IGNORECASE,
)

# Log format từ GatewayService RequestLoggingMiddleware:
# [gateway] POST /identity/api/v1/auth/login -> 401 (12.3 ms) ip=... trace=...
GATEWAY_REQ_PATTERN = re.compile(
    r"\[gateway\]\s+(?P<method>[A-Z]+)\s+(?P<path>\S+)\s+->\s+(?P<status>\d{3})\b(?P<rest>.*)",
    re.IGNORECASE,
)
AUTH_PATH_PATTERN = re.compile(r"/auth/(login|reset-password|refresh-token)", re.IGNORECASE)
SENSITIVE_PATH_PATTERN = re.compile(
    r"(/admin/|/crawl/tokens|/api/internal|/quality/relabel|/scheduler/)",
    re.IGNORECASE,
)
QUALITY_ABUSE_WINDOW_SECONDS = int(os.getenv("QUALITY_ABUSE_WINDOW_SECONDS", "300"))
QUALITY_ABUSE_THRESHOLD = int(os.getenv("QUALITY_ABUSE_THRESHOLD", "2"))

AI_MOD_PATTERN = re.compile(
    r"(ModerationAutoHiddenEvent|moderation\.auto_hidden|ToxicityScore\s*>\s*0\.7|\[QUALITY_FLAGGED\])",
    re.IGNORECASE,
)
QUALITY_ABUSE_PATTERN = re.compile(
    r"\[QUALITY_ABUSE\]\s+user=(?P<user>\S+)\s+authorId=(?P<author_id>\S+)\s+type=(?P<ctype>\S+)\s+toxicity=(?P<tox>\S+)\s+score=(?P<score>\d+)\s+reason=(?P<reason>.+)",
    re.IGNORECASE,
)
ACCOUNT_LOCK_PATTERN = re.compile(
    r"(Tài khoản đã bị khoá|Tài khoản đã bị khóa|Account locked)",
    re.IGNORECASE,
)


class UnixHTTPConnection(http.client.HTTPConnection):
    def __init__(self, sock_path: str):
        super().__init__("localhost")
        self.sock_path = sock_path

    def connect(self):
        sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        sock.settimeout(10)
        sock.connect(self.sock_path)
        self.sock = sock


def docker_get(path: str) -> tuple[int, bytes]:
    conn = UnixHTTPConnection(DOCKER_SOCK)
    try:
        conn.request("GET", path)
        resp = conn.getresponse()
        return resp.status, resp.read()
    finally:
        conn.close()


def send_discord_embeds(embeds: list[dict]):
    if not DISCORD_WEBHOOK_URL or not embeds:
        return
    # Discord cho phép tối đa 10 embeds mỗi request
    for i in range(0, len(embeds), 10):
        batch = embeds[i : i + 10]
        req = urllib.request.Request(
            DISCORD_WEBHOOK_URL,
            data=json.dumps({"embeds": batch}).encode("utf-8"),
            headers={
                "Content-Type": "application/json",
                "User-Agent": "DevRadar-SecurityMonitor/2.0",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=10):
                pass
        except Exception as e:
            print(f"[warn] Discord send failed: {e}", flush=True)


def make_embed(title: str, description: str, color: int, fields: list[dict] | None = None) -> dict:
    embed = {
        "title": title[:256],
        "description": description[:4000],
        "color": color,
        "footer": {"text": f"{DEPLOY_HOSTNAME} • Security & Ops Monitor"},
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }
    if fields:
        embed["fields"] = fields[:25]
    return embed


def decode_docker_logs(raw: bytes) -> list[str]:
    """Decode Docker multiplexed stream (or raw TTY lines) cleanly."""
    lines: list[str] = []
    idx = 0
    n = len(raw)
    while idx + 8 <= n and raw[idx] in (1, 2) and raw[idx + 1 : idx + 4] == b"\x00\x00\x00":
        frame_len = int.from_bytes(raw[idx + 4 : idx + 8], "big")
        idx += 8
        chunk = raw[idx : idx + frame_len].decode("utf-8", errors="replace")
        idx += frame_len
        lines.extend(chunk.splitlines())
    if not lines and raw:
        lines = raw.decode("utf-8", errors="replace").splitlines()
    return lines


def get_health_state(container: dict) -> str:
    state = container.get("State", "")
    status = container.get("Status", "")
    if "(unhealthy)" in status:
        return "unhealthy"
    if state in ("exited", "dead"):
        return f"stopped ({status})"
    if "(healthy)" in status:
        return "healthy"
    return state or "unknown"


def prune_window(dq: deque, now: int):
    while dq and now - dq[0][0] > WINDOW_SECONDS:
        dq.popleft()


def main():
    print(f"DevRadar Security & Ops Monitor started (interval={POLL_INTERVAL}s)", flush=True)
    last_states: dict[str, str] = {}
    last_ts = int(time.time())
    sent_recent: dict[str, float] = {}

    # Sliding windows lưu (timestamp, detail)
    sec_windows: dict[str, deque] = defaultdict(deque)
    quality_abuse_windows: dict[str, deque] = defaultdict(deque)

    while True:
        now = int(time.time())
        embeds: list[dict] = []
        health_lines: list[str] = []
        error_lines: list[str] = []
        ai_mod_lines: list[str] = []

        try:
            code, body = docker_get("/containers/json?all=true")
            if code == 200:
                containers = json.loads(body.decode("utf-8"))
                for c in containers:
                    names = [n.lstrip("/") for n in c.get("Names", [])]
                    cname = names[0] if names else c.get("Id", "")[:12]
                    if not cname.startswith("devradar-") or cname in IGNORE_CONTAINERS:
                        continue

                    cur_state = get_health_state(c)
                    prev_state = last_states.get(cname)
                    if prev_state is not None and cur_state != prev_state:
                        if cur_state == "unhealthy" or cur_state.startswith("stopped"):
                            health_lines.append(f"🔴 `{cname}`: **{prev_state} → {cur_state}**")
                        elif prev_state == "unhealthy" or prev_state.startswith("stopped"):
                            embeds.append(
                                make_embed(
                                    "🟢 Container Phục hồi",
                                    f"`{cname}` đã chuyển về trạng thái **{cur_state}**.",
                                    COLOR_RECOVERY,
                                )
                            )
                    last_states[cname] = cur_state

                    if c.get("State") != "running":
                        continue

                    lcode, lbody = docker_get(
                        f"/containers/{c['Id']}/logs?stdout=1&stderr=1&since={last_ts}&timestamps=0"
                    )
                    if lcode != 200 or not lbody:
                        continue

                    for line in decode_docker_logs(lbody):
                        clean = line.strip()
                        if not clean:
                            continue

                        # 1. Phân tích log Gateway cho Security & Spam
                        gw_match = GATEWAY_REQ_PATTERN.search(clean)
                        if gw_match:
                            status_code = int(gw_match.group("status"))
                            path = gw_match.group("path")
                            method = gw_match.group("method")
                            detail = f"`{method} {path}` → **{status_code}**"

                            if status_code == 429:
                                sec_windows["rate_limit"].append((now, detail))
                            elif status_code in (401, 403):
                                if AUTH_PATH_PATTERN.search(path):
                                    sec_windows["auth_fail"].append((now, detail))
                                if SENSITIVE_PATH_PATTERN.search(path):
                                    sec_windows["probe"].append((now, detail))

                        # 2. Phát hiện tài khoản bị khóa hoặc AI tự động ẩn nội dung
                        if ACCOUNT_LOCK_PATTERN.search(clean):
                            sec_windows["auth_fail"].append((now, f"`{cname}`: {clean[:140]}"))

                        if AI_MOD_PATTERN.search(clean):
                            sig = f"aimod:{clean[:100]}"
                            if now - sent_recent.get(sig, 0) >= 120:
                                sent_recent[sig] = now
                                ai_mod_lines.append(f"🛡️ `{cname}`: `{clean[:220]}`")

                        qa_match = QUALITY_ABUSE_PATTERN.search(clean)
                        if qa_match:
                            u_label = qa_match.group("user")
                            a_id = qa_match.group("author_id")
                            ctype = qa_match.group("ctype")
                            tox = qa_match.group("tox")
                            score = qa_match.group("score")
                            reason = qa_match.group("reason")[:100]
                            acct_key = f"{u_label}|{a_id}"
                            quality_abuse_windows[acct_key].append(
                                (now, f"• `{ctype}` | `tox={tox}` | `score={score}` — {reason}")
                            )

                        # 3. Lỗi hệ thống nghiêm trọng / Token Pool
                        if ERROR_PATTERN.search(clean):
                            sig = f"err:{cname}:{clean[:120]}"
                            if now - sent_recent.get(sig, 0) >= 300:
                                sent_recent[sig] = now
                                error_lines.append(f"⚠️ `{cname}`: `{clean[:240]}`")

            last_ts = now
        except Exception as e:
            print(f"[error] Monitor loop failed: {e}", flush=True)

        # Kiểm tra ngưỡng các cửa sổ trượt bảo mật
        for key in ("auth_fail", "rate_limit", "probe"):
            prune_window(sec_windows[key], now)

        if len(sec_windows["auth_fail"]) >= AUTH_FAIL_THRESHOLD and now - sent_recent.get("sec:auth_fail", 0) >= 180:
            sent_recent["sec:auth_fail"] = now
            samples = "\n".join(x[1] for x in list(sec_windows["auth_fail"])[-6:])
            embeds.append(
                make_embed(
                    "🚨 KHẨN CẤP: Bất thường Đăng nhập / Brute-Force",
                    f"Phát hiện **{len(sec_windows['auth_fail'])}** lần thất bại xác thực/khóa tài khoản trong {WINDOW_SECONDS}s gần nhất.",
                    COLOR_CRITICAL,
                    [{"name": "Mẫu sự kiện gần nhất", "value": samples[:1024], "inline": False}],
                )
            )

        if len(sec_windows["rate_limit"]) >= RATE_LIMIT_THRESHOLD and now - sent_recent.get("sec:rate_limit", 0) >= 180:
            sent_recent["sec:rate_limit"] = now
            samples = "\n".join(x[1] for x in list(sec_windows["rate_limit"])[-6:])
            embeds.append(
                make_embed(
                    "⚠️ CẢNH BÁO SPAM / FLOOD: Kích hoạt Rate Limit (429)",
                    f"Gateway đã chặn **{len(sec_windows['rate_limit'])}** request vượt ngưỡng trong {WINDOW_SECONDS}s gần nhất.",
                    COLOR_WARNING,
                    [{"name": "Endpoint bị spam", "value": samples[:1024], "inline": False}],
                )
            )

        if len(sec_windows["probe"]) >= PROBE_THRESHOLD and now - sent_recent.get("sec:probe", 0) >= 180:
            sent_recent["sec:probe"] = now
            samples = "\n".join(x[1] for x in list(sec_windows["probe"])[-6:])
            embeds.append(
                make_embed(
                    "🚨 KHẨN CẤP BẢO MẬT: Dò quét / Truy cập trái phép API nhạy cảm",
                    f"Phát hiện **{len(sec_windows['probe'])}** lượt truy cập bị từ chối (401/403) vào endpoint Admin/Internal trong {WINDOW_SECONDS}s.",
                    COLOR_CRITICAL,
                    [{"name": "Chi tiết", "value": samples[:1024], "inline": False}],
                )
            )

        if health_lines:
            embeds.append(
                make_embed(
                    "🔴 KHẨN CẤP HẠ TẦNG: Container gặp sự cố",
                    "\n".join(health_lines[:10]),
                    COLOR_CRITICAL,
                )
            )

        # Cảnh báo tài khoản đăng lạm dụng chức năng hệ thống (Quality / Moderation)
        for acct_key, dq in list(quality_abuse_windows.items()):
            while dq and now - dq[0][0] > QUALITY_ABUSE_WINDOW_SECONDS:
                dq.popleft()
            if len(dq) >= QUALITY_ABUSE_THRESHOLD and now - sent_recent.get(f"qabuse:{acct_key}", 0) >= 180:
                sent_recent[f"qabuse:{acct_key}"] = now
                u_label, a_id = acct_key.split("|", 1)
                samples = "\n".join(x[1] for x in list(dq)[-5:])
                embeds.append(
                    make_embed(
                        "🚨 CẢNH BÁO LẠM DỤNG HỆ THỐNG (Quality Monitor)",
                        f"Tài khoản **{u_label}** (`{a_id}`) đã đăng **{len(dq)}** nội dung vi phạm/lạm dụng trong {QUALITY_ABUSE_WINDOW_SECONDS}s gần nhất.",
                        COLOR_WARNING,
                        [{"name": "Chi tiết các lượt bị gắn cờ", "value": samples[:1024], "inline": False}],
                    )
                )

        if ai_mod_lines:
            embeds.append(
                make_embed(
                    "🛡️ KIỂM DUYỆT AI: Tự động phát hiện nội dung vi phạm",
                    "\n".join(ai_mod_lines[:8]),
                    COLOR_WARNING,
                )
            )

        if error_lines:
            embeds.append(
                make_embed(
                    "⚠️ Lỗi Hệ thống / Crawler Token",
                    "\n".join(error_lines[:8]),
                    COLOR_CRITICAL,
                )
            )

        # Dọn dẹp bộ nhớ dedup
        sent_recent = {k: v for k, v in sent_recent.items() if now - v < 600}

        if embeds:
            send_discord_embeds(embeds)

        time.sleep(POLL_INTERVAL)


if __name__ == "__main__":
    main()
