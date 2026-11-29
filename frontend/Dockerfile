# ==========================================
# Giai đoạn 1: Build ứng dụng React với Node.js
# ==========================================
FROM node:20-alpine AS build

WORKDIR /app

# Tận dụng cache Docker layer cho dependencies
COPY package.json package-lock.json* ./

RUN npm ci || npm install

# Sao chép toàn bộ mã nguồn frontend
COPY . .

# Biến môi trường lúc build:
# - Mặc định VITE_API_BASE_URL rỗng ("") → frontend gọi relative URL cùng origin qua Nginx reverse proxy
#   (đúng cho mô hình Cloudflare Tunnel → Nginx :3000).
# - Có thể ghi đè khi build: --build-arg VITE_API_BASE_URL=https://api.example.com
ARG VITE_API_BASE_URL=""
ARG VITE_GATEWAY_WS_URL=""
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL}
ENV VITE_GATEWAY_WS_URL=${VITE_GATEWAY_WS_URL}

# Biên dịch ứng dụng React Vite sang static bundle
RUN npm run build

# ==========================================
# Giai đoạn 2: Serve với Nginx siêu nhẹ
# ==========================================
FROM nginx:alpine

# Xóa cấu hình mặc định của Nginx
RUN rm -rf /etc/nginx/conf.d/default.conf

# Sao chép cấu hình Nginx tùy chỉnh (SPA fallback, WebSocket, Gateway proxy)
COPY nginx.conf /etc/nginx/conf.d/default.conf

# Sao chép static bundle từ giai đoạn build
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
