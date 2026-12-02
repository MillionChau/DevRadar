# 🚀 DevRadar — Kiến Trúc Hệ Thống, Thuật Toán & Hướng Dẫn Vận Hành

**DevRadar** là nền tảng cộng đồng lập trình viên tích hợp phân tích năng lực GitHub, đánh giá sức khỏe hệ sinh thái công nghệ, kiểm duyệt nội dung tiếng Việt bằng NLP/ML và tự động sinh báo cáo kỹ thuật chuyên sâu.

---

## 📐 1. Cấu Trúc Ứng Dụng & Kiến Trúc Hạ Tầng

### 1.1. Cấu trúc các Dịch vụ (Frontend + Microservices)

| Thành phần | Công nghệ (Stack) | Port (Docker) | Chức năng chính |
| :--- | :--- | :--- | :--- |
| **Frontend** (`frontend/`) | React, TypeScript, Vite, Tailwind CSS, Nginx | `3000` | Giao diện người dùng, reverse proxy API qua Nginx về Gateway & MinIO |
| **GatewayService** (`services/GatewayService`) | .NET 10, **YARP Reverse Proxy** | `5000` (`8080`) | Cổng API tập trung, định tuyến, rate limit và tổng hợp Swagger |
| **IdentityService** (`services/IdentityService`) | .NET 10 Web API, PostgreSQL, Redis, MinIO | Nội bộ (`8080`) | Đăng ký/đăng nhập, JWT/Refresh Token, RBAC, hồ sơ & upload avatar/cover |
| **CommunityService** (`services/CommunityService`) | .NET 10 (Clean Architecture), PostgreSQL, SignalR | Nội bộ (`8080`) | Bài viết, bình luận, like/bookmark, follow, TechZone, Reputation/TSS, Leaderboard |
| **NotificationService** (`services/NotificationService`) | .NET 10 Web API, PostgreSQL, RabbitMQ, SignalR | Nội bộ (`8080`) | Xử lý thông báo sự kiện bất đồng bộ và đẩy real-time |
| **CrawlerGithubService** (`services/CrawlerGithubService`) | Python 3.12, FastAPI, MongoDB, Statsmodels, APScheduler | Nội bộ (`8000`) | Cào GitHub (REST/GraphQL), chấm điểm sức khỏe repo/ngôn ngữ, dự báo xu hướng, sinh báo cáo AI |
| **QualityService** (`services/QualityService`) | Python 3.11, FastAPI, MongoDB, Elasticsearch, Underthesea | Nội bộ (`8001`) | Tiền xử lý, chuẩn hóa teencode/typo, phân loại IT/Toxicity & chấm điểm bài viết/bình luận |

### 1.2. Kiến trúc Hạ tầng (Database-per-Service)

```mermaid
flowchart LR
    Client["Client Browser"] --> Nginx["devradar-frontend (Nginx :3000)"]
    Nginx -->|"API Routes"| Gateway["devradar-gateway-api (YARP :5000)"]
    Nginx -->|"/devradar-*"| MinIO["devradar-minio (:9000)"]

    Gateway --> Identity["identity-api"]
    Gateway --> Community["community-api"]
    Gateway --> Notification["notification-api"]
    Gateway --> Crawler["crawler-api"]
    Gateway --> Quality["quality-api"]

    Identity --> IdDB[("identity-db (Postgres 16)")]
    Identity --> Redis[("redis 7")]
    Identity --> MinIO

    Community --> ComDB[("community-db (Postgres 16)")]
    Community --> Redis
    Community --> Quality
    Community --> Notification
    Community <-->|"Events"| RabbitMQ["rabbitmq 3"]

    Notification --> NotifDB[("notification-db (Postgres 16)")]
    Notification <-->|"Events"| RabbitMQ

    Crawler --> CrawlMongo[("crawler-mongo (Mongo 7)")]
    Crawler --> Redis

    Quality --> QualMongo[("quality-mongo (Mongo 7)")]
    Quality --> ES[("elasticsearch 8.11")]
    Quality <-->|"Events"| RabbitMQ
```

| Hạ tầng | Container | Port Host (Dev) | Vai trò |
| :--- | :--- | :--- | :--- |
| **PostgreSQL 16** (×3) | `devradar-identity-db`, `devradar-community-db`, `devradar-notification-db` | `5432`, `5433`, `5434` | Lưu trữ tách biệt dữ liệu Identity, Community và Notification |
| **MongoDB 7** (×2) | `devradar-crawler-mongo`, `devradar-quality-mongo` | Nội bộ | Lưu repositories, snapshot lịch sử, báo cáo và log kiểm duyệt |
| **Elasticsearch 8.11** | `devradar-elasticsearch` | Nội bộ | Hỗ trợ tìm kiếm mờ (Fuzzy) chuẩn hóa từ vựng tiếng Việt cho `QualityService` |
| **Redis 7** | `devradar-redis` | Nội bộ | Cache phiên, dữ liệu nóng & trạng thái |
| **RabbitMQ 3** | `devradar-rabbitmq` | Nội bộ | Message broker giao tiếp bất đồng bộ giữa các service |
| **MinIO** | `devradar-minio` (+ `minio-init`) | `9000`, `9001` | Object storage với 3 bucket: `devradar-avatars`, `devradar-covers`, `devradar-models` |

---

## 🧠 1B. Thuật Toán Sử Dụng (Trọng Tâm Các Thuật Toán Trong Báo Cáo)

### 1B.1. Thuật toán Sinh & Suy luận Báo cáo Kỹ thuật (`TechReportGenerator`)
Mã nguồn: [`services/CrawlerGithubService/app/services/report_generator.py`](services/CrawlerGithubService/app/services/report_generator.py)

Hệ thống sinh báo cáo vận hành theo mô hình **Hybrid 2 tầng**:
1. **Tầng Trích xuất Ngữ cảnh Định lượng (`get_metrics_context`)**:
   - **Nhánh `REPOSITORY`**: Truy vấn repo từ MongoDB (hoặc fetch live on-demand qua GitHub API nếu thiếu commits), đánh giá qua `RepositoryHealthModel`, tính 5 trục năng lực (Maintenance, Activity Frequency, Community Support, Technical Depth, Project Reputation), tỷ lệ `Fork-to-Star`, `Issue-to-Star`, độ ổn định commit 12 tuần (`commit_consistency_rate`) và 4 chuẩn OSS (`README`, `License`, `CI/CD`, `CONTRIBUTING`).
   - **Nhánh `MONTHLY_TREND`**: Chấm điểm toàn bộ ngôn ngữ bằng `LanguageHealthModel`, phân nhóm `top_gainers_of_month` (theo `growth_rate_pct`), `established_market_leaders` (theo `total_stars`) và `cooling_technologies`.
   - **Nhánh `TREND / LANGUAGE / FRAMEWORK / DEVOPS`**: Lọc tập repo khớp `target_tech`, tính `fork_to_star_ratio` và `avg_health_score` (mẫu top 15 repo qua `RepositoryHealthModel`).
2. **Tầng Suy luận & Sinh Báo cáo (LLM + Deductive Fallback Engine)**:
   - **LLM Generation**: Gọi AI client (`ai_client.generate_text`) kèm `metrics_snapshot`, kiểm tra hậu kiểm đầu ra (`len >= 1500` ký tự và có phần kết luận/phán quyết).
   - **Cognitive Deductive / Heuristic Engine (`_generate_heuristic_report`)**: Kích hoạt tự động khi LLM lỗi, rate-limit hoặc bị cắt cụt. Suy luận định lượng trực tiếp để đưa ra:
     - **Production Readiness** (`REPOSITORY`): Đạt chuẩn khi `health_score >= 80.0`, `has_license` và `has_cicd`; phân tích hành vi dev qua tỷ lệ `fork_to_star` (`>= 15%` thực chiến cao, `>= 8%` cân bằng, `< 8%` thiên về tham khảo).
     - **Technology Radar** (`TREND` / `MONTHLY_TREND`): Phân loại 4 vòng **ADOPT / TRIAL / ASSESS / HOLD** (nhánh `TREND`: `ADOPT` khi `avg_health >= 85.0` và `fork_to_star >= 10.0`; `TRIAL` khi `avg_health >= 75.0`; còn lại `ASSESS`).

### 1B.2. Đánh giá Sức khỏe Repository (`RepositoryHealthModel`)
Mã nguồn: [`repository_health.py`](services/CrawlerGithubService/app/core_models/health/repository_health.py), [`repository_features.py`](services/CrawlerGithubService/app/core_models/features/repository_features.py)
- **Weighted Scoring** (cấu hình trong `crawl_config.py`): `activity (0.30)` + `community (0.25)` + `maintenance (0.25)` + `growth (0.20)`.
- **Trích xuất đặc trưng**:
  - `activity_score` = `0.6 * commit_activity + 0.4 * recency_activity` (dựa trên `commits_30d` và `days_since_last_push`, clip `[20, 98]`).
  - `community_score` = `0.45 * star_score + 0.35 * fork_score + 0.20 * contrib_score` chuẩn hóa `log1p` (mốc `250k` stars, `40k` forks, `500` contributors, clip `[20, 98]`).
  - `maintenance_score` = `0.65 * issue_resolution_rate + 0.35 * stability_score` (tách rời recency để không trùng lặp với Activity, clip `[25, 98]`).
  - `growth_score`: **Tanh Scaling** `55.0 + 35.0 * tanh((star_growth_rate - 0.06) * 10.0)` (clip `[30, 94]`).
- **Xếp loại**: `HEALTHY (>= 80)`, `MODERATE (>= 60)`, `AT_RISK (>= 40)`, `CRITICAL (< 40)`; hạng `A+ (>= 85)`, `A (>= 75)`, `B (>= 60)`, `C (< 60)`.

### 1B.3. Đánh giá Sức khỏe Ngôn ngữ V3 (`LanguageHealthModel`)
Mã nguồn: [`language_health.py`](services/CrawlerGithubService/app/core_models/health/language_health.py), [`language_features.py`](services/CrawlerGithubService/app/core_models/features/language_features.py)
- **Weighted Scoring**: `density (0.15)`, `popularity (0.25)`, `ecosystem (0.35)`, `growth (0.25)`. Khi `INSUFFICIENT_HISTORY`, tự động tái phân bổ trọng số trên 3 trục `Stock + Flow`.
- **Chuẩn hóa 3 chiều**:
  - **Stock**: `popularity` & `repo_density` chuẩn hóa `log1p` theo *Universal Reference Scale* cố định.
  - **Flow**: `0.50 * coverage_pct + 0.35 * intensity_score + 0.15 * fork_depth`.
  - **Momentum**: Tanh Scaling trên trung bình tăng trưởng repo/star, kèm **Fallback Ladder 4 tầng** cho Robust Z-score (`MAD -> IQR -> Percentile Rank -> 0.0`) và **Confidence Score** `[0.20, 1.0]` theo cỡ mẫu (`N < 10 / 30 / 100`), lịch sử và `jaccard_similarity`.

### 1B.4. Phân tích Xu hướng & Dự báo Chuỗi thời gian
Mã nguồn: [`trend_analyzer.py`](services/CrawlerGithubService/app/core_models/trend/trend_analyzer.py), [`arima_model.py`](services/CrawlerGithubService/app/core_models/forecasting/arima_model.py)
- **Phân loại Xu hướng (`TechnologyTrendAnalyzer`)**: Tính `growth_rate` kỳ gần nhất và `momentum` (chênh lệch Moving Average ngắn `[-2:]` vs dài `[-4:]`), phân loại `EMERGING` (`growth_rate > 0.015` & `momentum > 0.01`), `GROWING` (`> 0.003`), `STABLE` (`>= -0.003`), `DECLINING` (`< -0.003`).
- **Dự báo Chuỗi thời gian (`TimeSeriesForecastModel`)**: Cơ chế fallback 3 tầng:
  1. **Holt's Damped Linear Trend (Exponential Smoothing)** (`statsmodels`) kèm `MAPE`, `RMSE` in-sample và dải tin cậy 95%.
  2. **ARIMA(1, 1, 0) with Drift**.
  3. **Linear Momentum Regression** (`np.polyfit` với hệ số giảm chấn `0.85`).

### 1B.5. Kiểm duyệt & Chấm điểm Chất lượng Nội dung (`QualityPipeline`)
Mã nguồn: [`pipeline.py`](services/QualityService/app/pipeline/pipeline.py), [`scorer.py`](services/QualityService/app/pipeline/scorer.py)
- **Pipeline 6 bước**: `TextCleaner` (bảo vệ code block/URL) → `TextNormalizer` (**Aho-Corasick** + **Elasticsearch Fuzzy** chuẩn hóa teencode/typo) → `VietnameseTokenizer` (**Underthesea**) → `ClassifierPipeline` (phân loại IT vs Non-IT & Toxicity `safe/suspicious/toxic`) → `QualityAnalyzerEngine` (Rule Engine) → `QualityScorer` (Weighted Scoring: `relevance 0.25`, `readability 0.20`, `structure 0.20`, `safety 0.20`, `content_quality 0.15`; tách ngưỡng cho `post` và `comment`).

---

## 🛠️ 2. Yêu Cầu Tiền Đề (Prerequisites)

Trước khi bắt đầu, hãy đảm bảo máy tính của bạn đã cài đặt các công cụ sau:

- **Git** (để quản lý mã nguồn và submodules)
- **Docker & Docker Compose** (khuyên dùng bản Desktop mới nhất)
- **.NET 10 SDK** (cho các dịch vụ C#/.NET)
- **Python 3.11+** (cho các dịch vụ Python)
- **PostgreSQL 15+** (nếu chạy local `CommunityService` không qua Docker)
- **MongoDB** (nếu chạy local `CrawlerGithubService` không qua Docker)

---

## 📥 3. Clone Mã Nguồn & Cập Nhật Submodules

Hệ thống DevRadar quản lý các dịch vụ theo mô hình Git Submodules. Hãy clone và cập nhật đầy đủ mã nguồn các submodules:

```bash
# Clone dự án kèm theo toàn bộ submodules
git clone --recursive https://github.com/MillionChau/DevRadar.git
cd DevRadar

# Nếu đã clone từ trước nhưng chưa pull các submodules, chạy lệnh:
git submodule update --init --recursive
```

---

## 🐳 4. Phương Pháp 1: Chạy Toàn Bộ Hệ Thống Với Docker Compose (Khuyên Dùng)

Toàn bộ hệ thống (6 service + hạ tầng: PostgreSQL ×3, MongoDB ×2, Elasticsearch) được đóng gói trong **một file `docker-compose.yml` duy nhất** tại thư mục gốc dự án.

| Container | Service | Port host | Ghi chú |
| :--- | :--- | :--- | :--- |
| `devradar-gateway-api` | API Gateway (YARP) | `5000` | Cổng vào duy nhất của hệ thống |
| `devradar-identity-api` | IdentityService | `5002` | PostgreSQL `identity-db` |
| `devradar-community-api` | CommunityService | `5145` | PostgreSQL `community-db` |
| `devradar-notification-api` | NotificationService | `5003` | PostgreSQL `notification-db` |
| `devradar-crawler-api` | CrawlerGithubService | `8000` | MongoDB Atlas (`MONGODB_URL`) |
| `devradar-quality-api` | QualityService | `8001` | MongoDB Atlas (`MONGODB_URL`) + `elasticsearch` |
| `devradar-frontend` | React + Nginx | `3000` | Reverse proxy `/identity`, `/community`, ... → Gateway; `/devradar-*` → MinIO |
| `devradar-elasticsearch` | Elasticsearch 8.11 | `9200` | Không mở port ra host (nội bộ) |

### Bước 1: Khởi động các Containers
Tại thư mục gốc dự án (`DevRadar/`), chạy lệnh:

```bash
docker compose up -d --build
```
*(Nếu sử dụng Docker Compose v1, dùng lệnh `docker-compose up -d --build`. Có thể đặt biến `POSTGRES_PASSWORD` và `GITHUB_ACCESS_TOKEN` bằng file `.env` tại thư mục gốc — mặc định mật khẩu Postgres là `123456`.)*

### Bước 2: Kiểm tra trạng thái các Containers
```bash
docker compose ps
```

### Bước 3: Xem Log hệ thống
```bash
# Xem log toàn bộ hệ thống
docker compose logs -f

# Xem log của từng service cụ thể
docker compose logs -f gateway-api
docker compose logs -f identity-api
docker compose logs -f community-api
docker compose logs -f notification-api
docker compose logs -f crawler-api
docker compose logs -f quality-api
```

### Bước 4: Truy cập các Dịch vụ
- **API Gateway (cổng vào chính)**: `http://localhost:5000` — Swagger tổng hợp tại `http://localhost:5000/swagger`
- **IdentityService API**: `http://localhost:5002/swagger` (qua gateway: `http://localhost:5000/identity/swagger`)
- **CommunityService API**: `http://localhost:5145/swagger` (qua gateway: `http://localhost:5000/community/swagger`)
- **NotificationService API**: `http://localhost:5003/swagger` (qua gateway: `http://localhost:5000/notification/swagger`)
- **CrawlerGithubService API (FastAPI Docs)**: `http://localhost:8000/docs` (qua gateway: `http://localhost:5000/crawler/docs`)
- **QualityService API (FastAPI Docs)**: `http://localhost:8001/docs` (qua gateway: `http://localhost:5000/quality/docs`)

### Dừng hệ thống
```bash
# Dừng và xóa containers (giữ dữ liệu trong volumes)
docker compose down

# Dừng và xóa cả dữ liệu (volumes)
docker compose down -v
```

### Kiểm thử hệ thống (smoke + E2E test)
Script kiểm tra container, health 6 service, định tuyến Gateway và luồng E2E
(register → login → refresh → me → đăng bài → like/bookmark → comment → report → quality analyze → notification → cleanup), toàn bộ qua API Gateway:

```powershell
# Windows PowerShell
.\scripts\run-tests.ps1

# Chỉ health check, bỏ luồng E2E
.\scripts\run-tests.ps1 -SkipE2E
```

```bash
# Linux / macOS / Git Bash
pwsh ./scripts/run-tests.ps1
```

---

## 🌐 4B. Triển Khai Production (Windows + Docker Desktop)

> Hướng dẫn đầy đủ: [`deploy/DEPLOY.md`](deploy/DEPLOY.md)

`docker-compose.yml` ở trên chỉ dành cho **môi trường dev**. Production dùng **`docker-compose.prod.yml`** — **không chạy song song hai file** trên cùng một máy (trùng tên container → lỗi `Conflict`).

| Khác biệt | Dev (`docker-compose.yml`) | Production (`docker-compose.prod.yml`) |
| :--- | :--- | :--- |
| Image | `build:` tại máy | `ghcr.io/<owner>/devradar-<service>:latest` (build trên máy bằng script hoặc do GitHub Actions build) |
| Port ra host | 3000, 5000, 5432–5434, 9000–9001 | Chỉ `127.0.0.1:3000` (Nginx) và `127.0.0.1:3001` (Uptime Kuma) |
| Secrets | Hard-code / mặc định | File `.env` |
| `ASPNETCORE_ENVIRONMENT` | Development | Production |
| Seed user test | Có | Không — chỉ Role/RBAC + admin (khi DB chưa có admin) |
| MongoDB / Elasticsearch | Atlas / luôn chạy | Atlas (hoặc `--profile mongo-local`) / tùy chọn `--profile elasticsearch` |
| Giám sát | — | Watchtower (Telegram), log-monitor (Discord), Uptime Kuma, healthcheck + log rotation |

### Triển khai 1 lệnh (build ngay trên máy chủ)

```powershell
powershell -ExecutionPolicy Bypass -File .\deploy\scripts\deploy-prod.ps1        # pull code + build + thay container
powershell -ExecutionPolicy Bypass -File .\deploy\scripts\deploy-prod.ps1 -Pull  # dùng image CI trên GHCR
```

Script tự `git pull` nhánh `development` + submodule, build 7 image prod, gỡ container ứng dụng cũ (không đụng DB/volume) và chạy lại stack. Kiểm tra: `docker compose -f docker-compose.prod.yml ps` (tất cả `healthy`) và `pwsh .\deploy\scripts\smoke-test.ps1 -AdminPassword '<...>'`.

### CI/CD tự động

Push/merge vào **`development`** hoặc **`main`** → `.github/workflows/deploy.yml`: detect service thay đổi (`git diff`, kể cả con trỏ submodule) → unit test → build & push `:latest` + `:<short-sha>` lên GHCR → Telegram. Watchtower trên máy chủ kéo image mới sau ≤ 5 phút. Các nhánh khác (vd `DR-001`) không kích hoạt CI.

> ⚠️ Service .NET/Python là **git submodule**: commit + push trong từng repo service trước, rồi commit con trỏ submodule ở repo DevRadar (hoặc `.\deploy\scripts\push-all.ps1`).

### Biến cấu hình bổ sung cho service .NET

| Biến | Service | Ý nghĩa |
| :--- | :--- | :--- |
| `Cors__AllowedOrigins` | Gateway, Community, Notification | Origin cho phép, phân tách dấu phẩy (mặc định `http://localhost:3000,http://localhost:5173`) |
| `Swagger__Enabled` | Community | Bật Swagger ngoài môi trường Development |
| `HttpsRedirection__Enabled` | Community | Mặc định `false` (TLS terminate ở Tailscale/Cloudflare) |
| `Seed__TestUsers` | Identity | Mặc định `true` ở Development, `false` ở môi trường khác |
| `Seed__AdminUserName` / `Seed__AdminEmail` / `Seed__AdminPassword` | Identity | Tạo admin khi `Seed__TestUsers=false` **và** DB chưa có admin (mật khẩu ≥ 12 ký tự) |

### Giới hạn ứng dụng

- Nội dung bài viết tối đa **50.000 ký tự** — đổi đồng thời `Community.Application/Common/Helpers/ContentLimits.cs` và `frontend/src/utils/contentLimits.ts`.
- Upload qua Nginx 50 MB; avatar 5 MB; Gateway rate limit 300 req/phút (crawler 60).

### Health check

`/healthz` (Nginx), `/identity/healthz`, `/community/healthz`, `/notification/healthz`, `/crawler/health`, `/quality/api/v1/quality/health`; Gateway nội bộ `http://gateway-api:8080/healthz`.

**Backup**: `deploy/backup/backup.ps1` (Task Scheduler) / `backup.sh` (cron) — `pg_dump` 3 PostgreSQL + `mc mirror` MinIO.

---

## 💻 5. Phương Pháp 2: Chạy Từng Service Riêng Lẻ (Local Development)

Phương pháp này thích hợp khi bạn đang phát triển, debug hoặc viết code cho một service cụ thể.

### 5.1. Chạy CommunityService (.NET 10)

1. **Chuẩn bị Database PostgreSQL**:
   Đảm bảo PostgreSQL đang chạy (mặc định trên port `5433` hoặc chỉnh cấu hình kết nối phù hợp).
   Cơ sở dữ liệu mặc định: `community-postgres`.

2. **Cấu hình chuỗi kết nối (`appsettings.json`)**:
   Mở file [`services/CommunityService/src/Community.API/appsettings.json`](file:///d:/Project/DevRadar/services/CommunityService/src/Community.API/appsettings.json):
   ```json
   "ConnectionStrings": {
     "DefaultConnection": "Server=localhost:5433;Database=community-postgres;User Id=postgres;Password=your_password"
   }
   ```

3. **Chạy Service**:
   ```bash
   cd services/CommunityService/src/Community.API
   dotnet restore
   dotnet run
   ```
   
   - **Swagger UI**: `http://localhost:5145/swagger`

---

### 5.2. Chạy QualityService (Python / FastAPI)

1. **Di chuyển vào thư mục service**:
   ```bash
   cd services/QualityService
   ```

2. **Tạo và kích hoạt môi trường ảo (Virtual Environment)**:
   - Trên **Windows**:
     ```powershell
     python -m venv venv
     .\venv\Scripts\activate
     ```
   - Trên **Linux / macOS**:
     ```bash
     python3 -m venv venv
     source venv/bin/activate
     ```

3. **Cài đặt thư viện**:
   ```bash
   pip install -r requirements.txt
   ```

4. **Tạo file cấu hình môi trường `.env`**:
   Sao chép file `.env.example` thành `.env` (nếu có) hoặc tạo file `.env` chứa các biến cần thiết:
   ```env
   APP_NAME=QualityService
   APP_ENV=development
   HOST=0.0.0.0
   PORT=8001
   ELASTICSEARCH_ENABLED=true
   ELASTICSEARCH_HOSTS=http://localhost:9200
   ```

5. **Khởi chạy ứng dụng**:
   ```bash
   uvicorn app.main:app --host 0.0.0.0 --port 8001 --reload
   ```

6. **Chạy kiểm thử (Unit Tests)**:
   ```bash
   pytest -v
   ```

   - **Swagger Docs**: `http://localhost:8001/docs`
   - **Health Check**: `http://localhost:8001/api/v1/quality/health`

---

### 5.3. Chạy CrawlerGithubService (Python / FastAPI)

1. **Di chuyển vào thư mục service**:
   ```bash
   cd services/CrawlerGithubService
   ```

2. **Tạo và kích hoạt môi trường ảo (Virtual Environment)**:
   - Trên **Windows**:
     ```powershell
     python -m venv venv
     .\venv\Scripts\activate
     ```
   - Trên **Linux / macOS**:
     ```bash
     python3 -m venv venv
     source venv/bin/activate
     ```

3. **Cài đặt thư viện**:
   ```bash
   pip install -r requirements.txt
   ```

4. **Cấu hình `.env`**:
   Đảm bảo cấu hình biến môi trường MongoDB trong `.env`:
   ```env
   MONGODB_URL=mongodb://localhost:27017/github-crawler
   MONGODB_DB_NAME=github-crawler
   ```

5. **Khởi chạy Web API & Scheduler**:
   ```bash
   uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
   ```

6. **Chạy Script Crawler thủ công (tùy chọn)**:
   ```bash
   python run_multi_level_crawler.py
   # Hoặc
   python run_demo_crawler.py
   ```

   - **Swagger Docs**: `http://localhost:8000/docs`

---

## 🛠️ 6. Xử Lý Sự Cố Thường Gặp (Troubleshooting)

### ❓ Thư mục `services/CommunityService` hoặc các service khác bị trống
- **Nguyên nhân**: Chưa tải dữ liệu từ Git Submodules.
- **Khắc phục**: Chạy lệnh `git submodule update --init --recursive` tại thư mục gốc dự án.

### ❓ Gateway trả về 502 khi mới `up`
- **Nguyên nhân**: Các service backend chưa khởi động xong (đặc biệt .NET cần vài chục giây lần đầu).
- **Khắc phục**: Đợi 30–60 giây rồi thử lại; kiểm tra `docker compose ps` và `docker compose logs -f gateway-api`.

### ❓ Lỗi xung đột Port (Port Conflicts)
- **Khắc phục**: Kiểm tra các tiến trình đang chiếm dụng port (`8000`, `8001`, `5001`, `9200`, `5433`). Tắt các ứng dụng đang chạy chiếm port hoặc thay đổi mapping port trong `docker-compose.yml` / `appsettings.json` / `.env`.

### ❓ Production: `Conflict. The container name "/devradar-xxx" is already in use`
- **Nguyên nhân**: container cũ (thường do từng chạy `docker-compose.yml` bản dev) giữ tên mà compose prod không nhận.
- **Khắc phục**: dùng `.\deploy\scripts\deploy-prod.ps1` (tự gỡ container ứng dụng), hoặc `docker rm -f devradar-xxx` rồi `docker compose -f docker-compose.prod.yml up -d`. Không xóa container `*-db`, `minio`, `redis`, `rabbitmq` khi chưa chắc chắn.

### ❓ Production: push code rồi nhưng web không đổi
- Push nhầm nhánh (chỉ `development`/`main` kích hoạt CI), CI đỏ do unit test, máy chủ đang chạy bản dev (không có Watchtower), hoặc Watchtower `unauthorized` (thiếu `GHCR_USERNAME`/`GHCR_TOKEN`).
- Cách nhanh nhất: chạy `.\deploy\scripts\deploy-prod.ps1` để build ngay trên máy.

### ❓ Production: container `unhealthy` / Gateway 502
- `docker compose -f docker-compose.prod.yml ps` và `docker logs <container> --tail 100`. API .NET chỉ `healthy` khi `/healthz` trả 200 (DB migrate xong).
- Thiếu biến bắt buộc → `docker compose -f docker-compose.prod.yml config -q` báo `... is required`.

### ❓ QualityService không kết nối được Elasticsearch
- **Khắc phục**: Đảm bảo container `devradar-elasticsearch` đang hoạt động ổn định (`docker compose ps`). Có thể chuyển `ELASTICSEARCH_ENABLED=false` trong `.env` của QualityService nếu muốn chạy thử nghiệm không cần Elasticsearch.

---

## 📝 7. Đóng Góp & Phát Triển (Contributing)
Vui lòng đọc hướng dẫn đóng góp mã nguồn và tạo Pull Request theo chuẩn của dự án DevRadar trước khi nộp code lên nhánh `main`.
