"""
DevRadar Lightweight Docker Log & Health Monitor -> Discord Webhook.
Zero external dependencies (pure Python 3 stdlib over /var/run/docker.sock).
"""
import http.client
import json
import os
import re
import socket
import time
import urllib.request
from datetime import datetime, timezone

DOCKER_SOCK = "/var/run/docker.sock"
DISCORD_WEBHOOK_URL = os.getenv("DISCORD_WEBHOOK_URL", "").strip()
POLL_INTERVAL = int(os.getenv("MONITOR_POLL_INTERVAL", "60"))
DEPLOY_HOSTNAME = os.getenv("DEPLOY_HOSTNAME", "devradar-prod")
SELF_NAME = "devradar-log-monitor"
IGNORE_CONTAINERS = {SELF_NAME, "devradar-minio-init"}

ERROR_PATTERN = re.compile(
    r"(ALL GitHub tokens|RATE_LIMITED|EXPIRED \(401|Unhandled exception|"
    r"\bFATAL\b|\bCRITICAL\b|\[ERROR\]|fail:|crit:)",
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


def send_discord(content: str):
    if not DISCORD_WEBHOOK_URL or not content.strip():
        return
    # Discord limit: 2000 chars per message
    chunks = [content[i : i + 1850] for i in range(0, len(content), 1850)]
    for chunk in chunks[:3]:
        req = urllib.request.Request(
            DISCORD_WEBHOOK_URL,
            data=json.dumps({"content": chunk}).encode("utf-8"),
            headers={
                "Content-Type": "application/json",
                "User-Agent": "DevRadar-LogMonitor/1.0",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=10):
                pass
        except Exception as e:
            print(f"[warn] Discord send failed: {e}", flush=True)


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


def main():
    print(f"DevRadar Discord Log Monitor started (interval={POLL_INTERVAL}s)", flush=True)
    last_states: dict[str, str] = {}
    last_ts = int(time.time())
    sent_recent: dict[str, float] = {}

    while True:
        now = int(time.time())
        alerts: list[str] = []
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
                            alerts.append(f"🔴 `{cname}` chuyển trạng thái: **{prev_state} → {cur_state}**")
                        elif prev_state in ("unhealthy",) or prev_state.startswith("stopped"):
                            alerts.append(f"🟢 `{cname}` đã phục hồi: **{cur_state}**")
                    last_states[cname] = cur_state

                    # Tail logs since last check
                    if c.get("State") == "running":
                        lcode, lbody = docker_get(
                            f"/containers/{c['Id']}/logs?stdout=1&stderr=1&since={last_ts}&timestamps=0"
                        )
                        if lcode == 200 and lbody:
                            for line in decode_docker_logs(lbody):
                                clean = line.strip()
                                if not clean or not ERROR_PATTERN.search(clean):
                                    continue
                                sig = f"{cname}:{clean[:120]}"
                                if now - sent_recent.get(sig, 0) < 300:
                                    continue
                                sent_recent[sig] = now
                                alerts.append(f"⚠️ `{cname}`: `{clean[:280]}`")
            last_ts = now
        except Exception as e:
            print(f"[error] Monitor loop failed: {e}", flush=True)

        # Prune old dedup keys
        sent_recent = {k: v for k, v in sent_recent.items() if now - v < 600}

        if alerts:
            ts_str = datetime.now(timezone.utc).astimezone().strftime("%Y-%m-%d %H:%M:%S")
            header = f"**[{DEPLOY_HOSTNAME}]** Log & Health Alert (`{ts_str}`)\n"
            send_discord(header + "\n".join(alerts[:12]))

        time.sleep(POLL_INTERVAL)


if __name__ == "__main__":
    main()
