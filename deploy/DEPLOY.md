# DevRadar — Triển khai Production (Windows + Docker Desktop + Cloudflare Tunnel)

Mô hình: **Hybrid / Self-hosted** trên máy Desktop Windows, CI build image trên GitHub Actions, đẩy lên **GHCR**, máy chủ tự kéo image mới bằng **Watchtower**, public ra Internet bằng **Cloudflare Tunnel** (không mở port router, không cần IP tĩnh).

```
 git push ──► GitHub Actions (deploy.yml)
               ├─ git diff → chỉ build service thay đổi
               └─ push ghcr.io/<owner>/devradar-<svc>:latest + :<sha>
                                   │  (poll 5 phút)
 Máy chủ Windows (Docker Desktop)  ▼
 ┌──────────────────────────────────────────────────────────────────┐
 │ watchtower ─ pull image mới → rolling restart → Telegram         │
 │                                                                  │
 │ cloudflared ─► frontend (Nginx :80, bind 127.0.0.1:3000)         │
 │                 ├─ /                 → SPA React                 │
 │                 ├─ /identity|community|notification|crawler|     │
 │                 │  quality|api|hubs  → gateway-api:8080 (YARP)   │
 │                 └─ /devradar-avatars|covers|models → minio:9000  │
 │ gateway-api ─► identity / community / notification (.NET 10)     │
 │             └► crawler / quality (FastAPI)                       │
 │ 3× postgres · redis · rabbitmq · minio · [elasticsearch] · [mongo]│
 └──────────────────────────────────────────────────────────────────┘
```

## Danh sách file

| File | Vai trò |
| --- | --- |
| `docker-compose.prod.yml` | Stack production: image GHCR, không publish port DB/MinIO/Gateway, healthcheck, log rotation, volume DataProtection, Watchtower, cloudflared (profile) |
| `.env.production.example` | Mẫu toàn bộ biến môi trường / secrets → copy thành `.env` |
| `.github/workflows/deploy.yml` | CI: detect thay đổi, build & push GHCR (`:latest`, `:<short-sha>`), báo Telegram |
| `deploy/cloudflared/config.yml.example` | Cấu hình tunnel khi chạy cloudflared trên Windows host |
| `deploy/backup/backup.ps1` / `backup.sh` | Backup `pg_dump` ×3 + `mc mirror` MinIO, xoay vòng, báo Telegram |
| `deploy/backup/restore.ps1` | Khôi phục từ 1 bản backup |
| `deploy/scripts/smoke-test.ps1` | Kiểm tra healthz, Swagger, Login JWT, Upload MinIO, Quality AI, Crawler, SignalR |
| `frontend/vercel.json` | (Tùy chọn) deploy frontend tĩnh lên Vercel |

Profile tùy chọn của compose:

| Profile | Bật thêm | Khi nào |
| --- | --- | --- |
| `tunnel` | `cloudflared` (container) | Dùng Cloudflare Tunnel dạng token (khuyên dùng) |
| `mongo-local` | `mongo` (1 container cho cả crawler + quality) | Không dùng MongoDB Atlas |
| `elasticsearch` | `elasticsearch` 8.11 | `ELASTICSEARCH_ENABLED=true` (tốn ~1 GB RAM) |

---

## 1. Chuẩn bị máy chủ Windows (1 lần)

1. Cài **Docker Desktop** (WSL2 backend). Settings → General: bật *Start Docker Desktop when you sign in*. Settings → Resources: cấp ≥ 6 GB RAM (≥ 8 GB nếu bật Elasticsearch).
2. Tắt Sleep cho máy: `powercfg /change standby-timeout-ac 0`.
3. Cài Git, clone repo (chỉ cần file compose + `.env` + `deploy/`, không cần build):
   ```powershell
   git clone https://github.com/MillionChau/DevRadar.git C:\DevRadar
   cd C:\DevRadar
   copy .env.production.example .env
   notepad .env   # điền toàn bộ giá trị CHANGE_ME, domain, Mongo Atlas, AI key, GitHub token...
   ```

## 2. GitHub Container Registry (GHCR)

**CI push**: workflow dùng `GITHUB_TOKEN` sẵn có (đã khai báo `permissions: packages: write`) — không cần tạo thêm.

**Repo submodule private?** Nếu các repo `services/*` là private, tạo PAT (fine-grained, *Contents: Read-only* cho 5 repo service) → lưu secret `SUBMODULES_TOKEN` trong repo DevRadar.

**Máy chủ pull image**:
1. GitHub → *Settings → Developer settings → Personal access tokens → Tokens (classic)* → *Generate new token* → chỉ chọn scope **`read:packages`**.
2. Điền vào `.env`: `GHCR_USERNAME=<github-username>`, `GHCR_TOKEN=<token>`.
3. Đăng nhập Docker trên máy chủ (để `docker compose pull` lần đầu):
   ```powershell
   $env:GHCR_TOKEN | docker login ghcr.io -u <github-username> --password-stdin
   ```
   *(Hoặc vào trang package trên GitHub → Package settings → Change visibility → Public, khi đó bỏ trống GHCR_USERNAME/TOKEN.)*
4. Lần build đầu tiên: GitHub → *Actions → Build & Push Images (GHCR) → Run workflow* → `services = all`.

## 3. Telegram Bot

1. Chat với **@BotFather** → `/newbot` → lấy **BOT_TOKEN** (dạng `123456789:AA...`).
2. Thêm bot vào group (hoặc chat riêng với bot), gửi 1 tin nhắn bất kỳ.
3. Mở `https://api.telegram.org/bot<BOT_TOKEN>/getUpdates` → lấy `chat.id` (group thường là số âm `-100...`).
4. Điền:
   - `.env` (server): `WATCHTOWER_NOTIFICATION_URL=telegram://<BOT_TOKEN>@telegram?chats=<CHAT_ID>`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` (cho script backup).
   - GitHub repo secrets: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` (báo kết quả CI).

## 4. Cloudflare Tunnel

Yêu cầu: domain đã trỏ nameserver về Cloudflare.

**Cách A — cloudflared trong Docker (khuyên dùng)**
1. Cloudflare dashboard → *Zero Trust → Networks → Tunnels → Create a tunnel* → **Cloudflared** → đặt tên `devradar`.
2. Ở bước cài connector, chọn Docker và copy **token** (chuỗi sau `--token`). Điền `CLOUDFLARE_TUNNEL_TOKEN=` trong `.env`.
3. Tab *Public Hostname* → *Add*: Subdomain/Domain = `devradar.example.com`, Service **HTTP** → URL `frontend:80`.
4. Chạy stack kèm `--profile tunnel` (bước 5).

**Cách B — cloudflared là Windows Service** → làm theo `deploy/cloudflared/config.yml.example`, service trỏ `http://localhost:3000`.

Khuyến nghị trong Cloudflare: *SSL/TLS → Full*, *Network → WebSockets: On* (mặc định bật, cần cho SignalR).

## 5. Khởi chạy

```powershell
cd C:\DevRadar
docker compose -f docker-compose.prod.yml config -q          # kiểm tra cú pháp + biến bắt buộc
docker compose -f docker-compose.prod.yml --profile tunnel pull
docker compose -f docker-compose.prod.yml --profile tunnel up -d
docker compose -f docker-compose.prod.yml ps                   # tất cả phải (healthy)
```

Thêm `--profile mongo-local` / `--profile elasticsearch` nếu dùng. Docker Desktop tự khởi động lại container sau khi reboot (`restart: unless-stopped`).

## 6. Kiểm tra sau triển khai

```powershell
# PowerShell 7+ (winget install Microsoft.PowerShell)
pwsh .\deploy\scripts\smoke-test.ps1 -AdminPassword '<SEED_ADMIN_PASSWORD>'
pwsh .\deploy\scripts\smoke-test.ps1 -BaseUrl https://devradar.example.com -AdminPassword '<...>'
```

Kiểm tra: `/healthz` (Nginx, Gateway, Identity, Community, Notification), `/health` Crawler, Quality health, Swagger Gateway + 5 swagger.json, Login JWT, `/auth/me`, upload avatar → MinIO → mở lại URL công khai, Quality analyze, Crawler scheduler, SignalR negotiate + WebSocket handshake.

Swagger Gateway chỉ truy cập nội bộ (không public qua Nginx). Xem tạm:
```powershell
docker run --rm -p 127.0.0.1:5000:8080 --network devradar_default alpine/socat tcp-listen:8080,fork,reuseaddr tcp-connect:gateway-api:8080
# mở http://localhost:5000/swagger
```

## 7. Vận hành

| Việc | Lệnh |
| --- | --- |
| Log 1 service | `docker compose -f docker-compose.prod.yml logs -f --tail 200 identity-api` |
| Cập nhật thủ công ngay | `docker compose -f docker-compose.prod.yml pull; docker compose -f docker-compose.prod.yml up -d` |
| Ép Watchtower kiểm tra ngay | `docker restart devradar-watchtower` |
| **Rollback** về 1 commit | đặt `IMAGE_TAG=<short-sha>` trong `.env` → `up -d` (và `docker stop devradar-watchtower` để không bị kéo lại `:latest`) |
| Quản trị RabbitMQ UI | `docker run --rm -p 127.0.0.1:15672:15672 --network devradar_default alpine/socat tcp-listen:15672,fork,reuseaddr tcp-connect:rabbitmq:15672` |

Log container được xoay vòng `10m × 5 file` (đổi bằng `LOG_MAX_SIZE`, `LOG_MAX_FILE`).

## 8. Backup định kỳ

```powershell
# chạy thử
powershell -ExecutionPolicy Bypass -File .\deploy\backup\backup.ps1
# đặt lịch 02:30 hằng ngày (PowerShell Admin)
$a = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -ExecutionPolicy Bypass -File C:\DevRadar\deploy\backup\backup.ps1"
$t = New-ScheduledTaskTrigger -Daily -At 2:30am
Register-ScheduledTask -TaskName "DevRadar Backup" -Action $a -Trigger $t -RunLevel Highest
```

Kết quả: `BACKUP_DIR\<yyyyMMdd-HHmmss>\{devradar-identity,community-postgres,notification-postgres}-*.dump` + `minio\`. Giữ `BACKUP_RETENTION_DAYS` ngày. Nên đồng bộ thư mục này lên OneDrive/Google Drive.

Khôi phục: `.\deploy\backup\restore.ps1 -BackupPath D:\DevRadarBackups\<stamp>`.

## 9. (Tùy chọn) Frontend tách riêng Vercel / Cloudflare Pages

1. Tunnel thêm hostname `api.example.com` → `frontend:80` (Nginx vẫn làm proxy API + MinIO).
2. Vercel: Root Directory `frontend`, Environment Variables:
   `VITE_API_BASE_URL=https://api.example.com`, `VITE_GATEWAY_WS_URL=wss://api.example.com`. `frontend/vercel.json` đã cấu hình SPA rewrite.
   Cloudflare Pages: Build `npm run build`, Output `dist`, cùng 2 biến trên (Pages tự fallback SPA).
3. `.env` server: `CORS_ALLOWED_ORIGINS=https://app.example.com,https://api.example.com`, `MINIO_PUBLIC_URL=https://api.example.com`.

## 10. Lưu ý bảo mật (làm ngay)

- Repo đang chứa **secret thật trong git**: chuỗi kết nối MongoDB Atlas (`docker-compose.yml`, `services/*/app/core/config.py`), OAuth GitHub/Google ClientSecret (`services/IdentityService/src/Identity.API/appsettings.json`), JWT secret mặc định. → **Đổi mật khẩu user Atlas, rotate OAuth client secret**, dùng JWT secret mới trong `.env`.
- Production không seed user test (`SEED_TEST_USERS=false`); admin chỉ được tạo khi `SEED_ADMIN_PASSWORD` ≥ 12 ký tự. Nếu DB production đã từng chạy chế độ dev, hãy xóa/khóa các tài khoản `chautantan`, `postman_user`, `moderator` và đổi mật khẩu `admin`.
- Watchtower mount `docker.sock` (toàn quyền Docker) — chỉ dùng image chính thức.
