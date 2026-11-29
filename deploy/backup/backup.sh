#!/usr/bin/env bash
# =====================================================================
# DevRadar - backup 3 PostgreSQL (pg_dump) + MinIO (mc mirror)
# Dùng cho Linux / WSL2 / Git Bash. Trên Windows thuần dùng backup.ps1.
#
#   ./deploy/backup/backup.sh [path/to/.env]
# Cron (02:30 hằng ngày):
#   30 2 * * * /opt/devradar/deploy/backup/backup.sh /opt/devradar/.env >> /var/log/devradar-backup.log 2>&1
# =====================================================================
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="${1:-$SCRIPT_DIR/../../.env}"

get_env() {  # get_env KEY DEFAULT  (đọc .env mà không source để tránh thực thi nội dung)
  local v=""
  [[ -f "$ENV_FILE" ]] && v="$(grep -E "^$1=" "$ENV_FILE" | tail -n1 | cut -d= -f2- | sed -e 's/^["'\'']//' -e 's/["'\'']$//')"
  echo "${v:-$2}"
}

BACKUP_ROOT="$(get_env BACKUP_DIR_UNIX /var/backups/devradar)"
RETENTION="$(get_env BACKUP_RETENTION_DAYS 14)"
PG_USER="$(get_env POSTGRES_USER postgres)"
MINIO_USER="$(get_env MINIO_ROOT_USER minioadmin)"
MINIO_PASS="$(get_env MINIO_ROOT_PASSWORD "")"
TG_TOKEN="$(get_env TELEGRAM_BOT_TOKEN "")"
TG_CHAT="$(get_env TELEGRAM_CHAT_ID "")"
NETWORK="devradar_default"
MINIO_IMAGE="cgr.dev/chainguard/minio:latest"

STAMP="$(date +%Y%m%d-%H%M%S)"
TARGET="$BACKUP_ROOT/$STAMP"
mkdir -p "$TARGET"
LOG="$TARGET/backup.log"
log() { echo "[$(date +%H:%M:%S)] $*" | tee -a "$LOG"; }
notify() {
  [[ -z "$TG_TOKEN" || -z "$TG_CHAT" ]] && return 0
  curl -fsS -X POST "https://api.telegram.org/bot${TG_TOKEN}/sendMessage" \
    --data-urlencode "chat_id=${TG_CHAT}" --data-urlencode "text=$1" >/dev/null || log "Không gửi được Telegram"
}

errors=()

for pair in "devradar-identity-db:devradar-identity" "devradar-community-db:community-postgres" "devradar-notification-db:notification-postgres"; do
  container="${pair%%:*}"; db="${pair#*:}"; file="$db-$STAMP.dump"
  log "pg_dump $db ..."
  if docker exec "$container" pg_dump -U "$PG_USER" -d "$db" -Fc -Z 6 -f "/tmp/$file" \
     && docker cp "$container:/tmp/$file" "$TARGET/$file"; then
    docker exec "$container" rm -f "/tmp/$file" >/dev/null
    log "  OK $file ($(du -h "$TARGET/$file" | cut -f1))"
  else
    errors+=("$db"); log "  LỖI $db"
  fi
done

if [[ -n "$MINIO_PASS" ]]; then
  mkdir -p "$TARGET/minio"
  log "mc mirror MinIO ..."
  if docker run --rm --network "$NETWORK" \
       -e "MC_HOST_src=http://${MINIO_USER}:${MINIO_PASS}@minio:9000" \
       -v "$TARGET/minio:/backup" \
       --entrypoint mc "$MINIO_IMAGE" mirror --overwrite --quiet src /backup; then
    log "  OK MinIO"
  else
    errors+=("minio"); log "  LỖI MinIO"
  fi
else
  errors+=("minio: MINIO_ROOT_PASSWORD trống")
fi

find "$BACKUP_ROOT" -mindepth 1 -maxdepth 1 -type d -mtime "+$RETENTION" -print -exec rm -rf {} + | while read -r d; do log "Xóa backup cũ: $d"; done

SIZE="$(du -sh "$TARGET" | cut -f1)"
if [[ ${#errors[@]} -eq 0 ]]; then
  log "HOÀN TẤT: $TARGET ($SIZE)"; notify "✅ DevRadar backup OK
$STAMP - $SIZE"; exit 0
else
  log "CÓ LỖI: ${errors[*]}"; notify "❌ DevRadar backup LỖI
$STAMP: ${errors[*]}"; exit 1
fi
