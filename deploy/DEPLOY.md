# DevRadar — Triển khai Production (Windows + Docker Desktop)

Mô hình **Hybrid / Self-hosted**: máy Desktop Windows chạy toàn bộ stack bằng Docker Desktop; code được build thành image theo **một trong hai cách**:

| Cách | Khi nào dùng | Lệnh |
| --- | --- | --- |
| **A. Build ngay trên máy chủ** | Cần lên bản mới ngay, hoặc CI/GHCR chưa sẵn sàng | `.\deploy\scripts\deploy-prod.ps1` |
| **B. CI build → GHCR → Watchtower tự cập nhật** | Vận hành ổn định: push code là máy chủ tự kéo bản mới | push lên `development` / `main` |

Truy cập từ Internet qua **Tailscale** (đang dùng: `https://desktop-bu2qgk2.tail73c7d8.ts.net`) hoặc **Cloudflare Tunnel**. Cả hai đều trỏ vào Nginx `127.0.0.1:3000`, không cần mở port router.

```
 git push (development/main) ──► GitHub Actions (deploy.yml)
                                  ├─ detect-changes : git diff → chỉ service thay đổi
                                  ├─ test           : dotnet test / pytest
                                  └─ build-push     : ghcr.io/<owner>/devradar-<svc>:latest + :<sha>
                                                       │ (Watchtower poll 5 phút)
 Máy chủ Windows (Docker Desktop)                     ▼
 ┌────────────────────────────────────────────────────────────────────┐
 │ watchtower  ─ pull image mới → rolling restart → Telegram          │
 │ log-monitor ─ log lỗi / container down / tấn công → Discord        │
 │ uptime-kuma ─ dashboard uptime (127.0.0.1:3001)                    │
 │                                                                    │
 │ Tailscale / cloudflared ─► frontend (Nginx, 127.0.0.1:3000)        │
 │     ├─ /                                   → SPA React             │
 │     ├─ /identity|community|notification|crawler|quality|api|hubs   │
 │     │                                      → gateway-api (YARP)    │
 │     └─ /devradar-avatars|covers|models     → minio:9000            │
 │ gateway-api ─► identity / community / notification (.NET 10)       │
 │             └► crawler / quality (FastAPI)                         │
 │ 3× postgres · redis · rabbitmq · minio · [elasticsearch] · [mongo] │
 └────────────────────────────────────────────────────────────────────┘
```

## Danh sách file

| File | Vai trò |
| --- | --- |
| `docker-compose.prod.yml` | Stack production: image `ghcr.io/...`, không publish port DB/MinIO/Gateway, healthcheck, log rotation, volume DataProtection, Watchtower, Uptime Kuma, log-monitor, cloudflared (profile) |
| `docker-compose.yml` | **Chỉ dành cho dev** (build tại chỗ, bind-mount code, mở port DB). Không chạy song song với bản prod |
| `.env` | Toàn bộ biến môi trường / secrets của máy chủ (mẫu: `.env.production.example`) — không commit |
| `deploy/scripts/deploy-prod.ps1` | **Triển khai 1 lệnh**: pull code → build image prod (hoặc `-Pull` từ GHCR) → thay container → in trạng thái |
| `deploy/scripts/push-all.ps1` | Commit + push các submodule `services/*` rồi cập nhật con trỏ submodule ở repo gốc |
| `deploy/scripts/smoke-test.ps1` | Kiểm tra healthz, Swagger, Login JWT, upload MinIO, Quality AI, Crawler, SignalR |
| `deploy/monitor/discord_log_monitor.py` | Theo dõi log/container qua Docker socket, gửi cảnh báo Discord |
| `deploy/backup/backup.ps1` · `backup.sh` · `restore.ps1` | Backup `pg_dump` ×3 + `mc mirror` MinIO, xoay vòng, báo Telegram; khôi phục |
| `deploy/cloudflared/config.yml.example` | Cấu hình Cloudflare Tunnel khi chạy cloudflared trên Windows host |
| `.github/workflows/deploy.yml` | CI: detect → test → build & push GHCR → báo Telegram |
| `frontend/vercel.json` | (Tùy chọn) deploy frontend tĩnh lên Vercel |

Profile tùy chọn của compose:

| Profile | Bật thêm | Khi nào |
| --- | --- | --- |
| `tunnel` | `cloudflared` | Dùng Cloudflare Tunnel dạng token |
| `mongo-local` | `mongo` (1 container cho crawler + quality) | Không dùng MongoDB Atlas |
| `elasticsearch` | `elasticsearch` 8.11 | `ELASTICSEARCH_ENABLED=true` (tốn ~1 GB RAM) |

---

## 1. Chuẩn bị máy chủ Windows (1 lần)

1. Cài **Docker Desktop** (WSL2 backend). Settings → General: bật *Start Docker Desktop when you sign in*. Settings → Resources: ≥ 6 GB RAM (≥ 8 GB nếu bật Elasticsearch).
2. Tắt Sleep: `powercfg /change standby-timeout-ac 0`.
3. Clone repo **kèm submodule** và tạo `.env`:
   ```powershell
   git clone --recursive https://github.com/MillionChau/DevRadar.git
   cd DevRadar
   copy .env.production.example .env
   notepad .env   # điền CHANGE_ME, domain, Mongo Atlas, AI key, GitHub token...
   ```
4. **Nếu máy từng chạy bản dev** (`docker compose up` với `docker-compose.yml`): giữ nguyên `POSTGRES_PASSWORD`, `MINIO_ROOT_*`, `RABBITMQ_*` giống bản dev để đọc được dữ liệu cũ (volume dùng chung project `devradar`). Không chạy lại `docker-compose.yml` sau khi đã chuyển sang prod.

## 2. Triển khai — Cách A: build ngay trên máy chủ (khuyên dùng hiện tại)

```powershell
powershell -ExecutionPolicy Bypass -File .\deploy\scripts\deploy-prod.ps1
```

Script thực hiện:

1. Kiểm tra Docker và `.env`.
2. `git checkout development` → `git pull --ff-only` → `git submodule update --init --recursive`.
3. Build image prod cho 7 service (`frontend`, `gateway-api`, `identity-api`, `community-api`, `notification-api`, `crawler-api`, `quality-api`). File cấu hình build được sinh tự động vào `%TEMP%\devradar-prod-build.yml`; image gắn đúng tag `ghcr.io/<owner>/devradar-*:latest` như CI.
4. Gỡ các container ứng dụng cũ (chỉ container chạy code; **không đụng** DB / Redis / RabbitMQ / MinIO / volume) để tránh lỗi `Conflict. The container name ... is already in use`.
5. `docker compose -f docker-compose.prod.yml up -d --remove-orphans` và in trạng thái.

Tham số:

| Tham số | Ý nghĩa |
| --- | --- |
| `-Branch <tên>` | Build nhánh khác (mặc định `development`) |
| `-Pull` | Không build; kéo image CI đã build sẵn trên GHCR |

Build lại **một** service (ví dụ chỉ sửa frontend):

```powershell
docker compose -f docker-compose.prod.yml -f "$env:TEMP\devradar-prod-build.yml" build frontend
docker rm -f devradar-frontend
docker compose -f docker-compose.prod.yml up -d frontend
```

> `%TEMP%\devradar-prod-build.yml` chỉ tồn tại sau khi đã chạy `deploy-prod.ps1` ít nhất một lần.

## 3. Triển khai — Cách B: CI/CD tự động (GHCR + Watchtower)

### 3.1 Luồng

1. Push lên nhánh **`development`** hoặc **`main`** (các nhánh khác như `DR-001` **không** kích hoạt CI — merge PR vào `development`).
2. `deploy.yml` so sánh `git diff` để chọn service thay đổi (kể cả khi con trỏ submodule đổi), chạy **unit test** rồi mới build & push. Test lỗi ⇒ không có image mới.
3. Watchtower trên máy chủ kiểm tra GHCR 5 phút/lần, kéo image `:latest` mới và restart lần lượt; gửi Telegram.

> Code .NET/Python nằm trong **git submodule**: commit + push trong từng repo service trước, sau đó commit con trỏ submodule ở repo DevRadar (hoặc dùng `.\deploy\scripts\push-all.ps1`). Chỉ commit ở repo gốc thì CI vẫn build code cũ của service.

Chạy CI thủ công: GitHub → *Actions → Build & Push Images (GHCR) → Run workflow* → `services = all` (hoặc `frontend,community`...).

### 3.2 GHCR

- **CI push**: dùng `GITHUB_TOKEN` sẵn có (`permissions: packages: write`).
- **Submodule private**: tạo PAT fine-grained (*Contents: Read-only* cho 5 repo service) → secret `SUBMODULES_TOKEN`.
- **Máy chủ pull** (package private): PAT classic scope **`read:packages`** → điền `.env`: `GHCR_USERNAME`, `GHCR_TOKEN`, rồi:
  ```powershell
  docker login ghcr.io -u <github-username>     # mật khẩu = PAT
  ```
  Hoặc chuyển package `devradar-*` sang **Public** (Package settings → Change visibility) và để trống hai biến trên.

### 3.3 Telegram & Discord

- Telegram: **@BotFather** → `/newbot` → `BOT_TOKEN`; thêm bot vào group, mở `https://api.telegram.org/bot<BOT_TOKEN>/getUpdates` lấy `chat.id`.
  - `.env`: `WATCHTOWER_NOTIFICATION_URL=telegram://<BOT_TOKEN>@telegram?chats=<CHAT_ID>`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`.
  - GitHub secrets: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`.
- Discord (log-monitor): Server Settings → Integrations → Webhooks → copy URL → `.env`: `DISCORD_WEBHOOK_URL`.

## 4. Public ra Internet

**Tailscale (đang dùng)** — trên máy chủ:

```powershell
tailscale serve --bg 3000     # chỉ thiết bị trong tailnet truy cập được
tailscale funnel --bg 3000    # public Internet
```

**Cloudflare Tunnel** (domain riêng):
- Cách A — container: Zero Trust → Networks → Tunnels → Create → copy token → `.env`: `CLOUDFLARE_TUNNEL_TOKEN` → Public Hostname `devradar.example.com` → `http://frontend:80` → chạy kèm `--profile tunnel`.
- Cách B — Windows Service: theo `deploy/cloudflared/config.yml.example`, trỏ `http://localhost:3000`.

Sau khi đổi domain: cập nhật `.env` → `MINIO_PUBLIC_URL`, `CORS_ALLOWED_ORIGINS`, (OAuth) `OAUTH_*_REDIRECT_URI`, rồi chạy lại `deploy-prod.ps1`.

## 5. Kiểm tra sau triển khai

```powershell
docker compose -f docker-compose.prod.yml ps --format "table {{.Name}}\t{{.Image}}\t{{.Status}}"
pwsh .\deploy\scripts\smoke-test.ps1 -AdminPassword '<mật khẩu admin>'
```

- Cột IMAGE phải là `ghcr.io/...`, STATUS `healthy` (riêng `minio-init` là `exited (0)`).
- Health qua Nginx: `/healthz`, `/identity/healthz`, `/community/healthz`, `/notification/healthz`, `/crawler/health`, `/quality/api/v1/quality/health`.
- Uptime Kuma: `http://127.0.0.1:3001` (lần đầu tạo tài khoản quản trị).
- Swagger Gateway chỉ nội bộ, xem tạm:
  ```powershell
  docker run --rm -p 127.0.0.1:5000:8080 --network devradar_default alpine/socat tcp-listen:8080,fork,reuseaddr tcp-connect:gateway-api:8080
  # http://localhost:5000/swagger
  ```

## 6. Vận hành

| Việc | Lệnh |
| --- | --- |
| Log 1 service | `docker compose -f docker-compose.prod.yml logs -f --tail 200 community-api` |
| Cập nhật nhanh từ GHCR | `.\deploy\scripts\deploy-prod.ps1 -Pull` |
| Ép Watchtower kiểm tra ngay | `docker restart devradar-watchtower` |
| **Rollback** | đặt `IMAGE_TAG=<short-sha>` trong `.env` → `docker stop devradar-watchtower` → `docker compose -f docker-compose.prod.yml up -d` |
| RabbitMQ UI | `docker run --rm -p 127.0.0.1:15672:15672 --network devradar_default alpine/socat tcp-listen:15672,fork,reuseaddr tcp-connect:rabbitmq:15672` |

Log container xoay vòng `10m × 5 file` (`LOG_MAX_SIZE`, `LOG_MAX_FILE`).

## 7. Backup định kỳ

```powershell
powershell -ExecutionPolicy Bypass -File .\deploy\backup\backup.ps1      # chạy thử
# Đặt lịch 02:30 hằng ngày (PowerShell Admin)
$a = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -ExecutionPolicy Bypass -File C:\path\DevRadar\deploy\backup\backup.ps1"
$t = New-ScheduledTaskTrigger -Daily -At 2:30am
Register-ScheduledTask -TaskName "DevRadar Backup" -Action $a -Trigger $t -RunLevel Highest
```

Kết quả: `BACKUP_DIR\<yyyyMMdd-HHmmss>\*.dump` + `minio\`, giữ `BACKUP_RETENTION_DAYS` ngày. Khôi phục: `.\deploy\backup\restore.ps1 -BackupPath <thư mục>`.

## 8. Xử lý sự cố

| Triệu chứng | Nguyên nhân & cách xử lý |
| --- | --- |
| `Conflict. The container name "/devradar-xxx" is already in use` | Container cũ (thường từ bản dev) giữ tên mà compose không nhận. Container ứng dụng không chứa dữ liệu: `docker rm -f devradar-xxx` rồi `up -d` lại. `deploy-prod.ps1` đã tự làm bước này. Chỉ hỏi ý kiến trước khi xóa container `*-db`, `minio`, `redis`, `rabbitmq` |
| Cảnh báo `network devradar_default exists but was not created by compose` | Mạng do bản dev tạo — vô hại. Muốn hết: `docker compose -f docker-compose.prod.yml down` → `docker network rm devradar_default` → `up -d` |
| Push rồi nhưng web không đổi | (1) Push nhầm nhánh không kích hoạt CI; (2) CI đỏ (test lỗi); (3) máy chủ chạy bản dev, không có Watchtower; (4) Watchtower `unauthorized` do thiếu `GHCR_TOKEN`. Cách nhanh nhất: `deploy-prod.ps1` |
| Frontend mới nhưng API vẫn hành vi cũ | Container backend chưa được build lại / chưa thay. Build riêng service đó (mục 2) và `docker rm -f` container cũ |
| Container `unhealthy` | `docker logs <container> --tail 100`. API .NET chỉ healthy khi `/healthz` trả 200 (DB migrate xong) |
| Thiếu biến bắt buộc | `docker compose -f docker-compose.prod.yml config -q` báo `... is required` |

## 9. (Tùy chọn) Frontend tách riêng Vercel / Cloudflare Pages

1. Thêm hostname API (vd `api.example.com`) trỏ vào Nginx `:3000`.
2. Vercel: Root Directory `frontend`, biến `VITE_API_BASE_URL=https://api.example.com`, `VITE_GATEWAY_WS_URL=wss://api.example.com` (`frontend/vercel.json` đã có SPA rewrite). Cloudflare Pages: build `npm run build`, output `dist`, cùng 2 biến.
3. `.env` máy chủ: `CORS_ALLOWED_ORIGINS=https://app.example.com,https://api.example.com`, `MINIO_PUBLIC_URL=https://api.example.com`.

## 10. Lưu ý bảo mật

- **Tài khoản mẫu**: DB từng chạy chế độ dev nên còn các tài khoản seed (`admin`, `postman_user`, `moderator`, `chautantan`) và ~1.000 tài khoản giả lập `@devradar.local` (tạo bởi `scripts/seed_and_interact.py`). Mật khẩu mặc định của chúng nằm công khai trong code ⇒ **đổi mật khẩu `admin`, khóa/xóa các tài khoản mẫu** trước khi mở cho người dùng thật.
- `SEED_ADMIN_PASSWORD` chỉ có tác dụng khi DB **chưa có** tài khoản admin; không dùng để đổi mật khẩu admin hiện có.
- Secret thật từng nằm trong git (chuỗi MongoDB Atlas, OAuth ClientSecret, JWT secret mặc định) ⇒ rotate và chỉ khai báo trong `.env`.
- Watchtower, Uptime Kuma, log-monitor mount `docker.sock` — chỉ dùng image chính thức.
- Khi gửi log/curl để hỗ trợ: xóa header `Authorization` và cookie.

## 11. Giới hạn ứng dụng đáng chú ý

| Mục | Giá trị | Cấu hình tại |
| --- | --- | --- |
| Độ dài nội dung bài viết | 50.000 ký tự (gồm dòng tiêu đề) | `services/CommunityService/src/Community.Application/Common/Helpers/ContentLimits.cs` và `frontend/src/utils/contentLimits.ts` (đổi cả hai) |
| Upload qua Nginx | 50 MB | `frontend/nginx.conf` (`client_max_body_size`) |
| Avatar | 5 MB, JPG/PNG/WEBP/GIF | `IdentityService` `UsersController` |
| Rate limit Gateway | 300 req/phút (crawler 60) mỗi token/IP | `services/GatewayService/Program.cs` |
