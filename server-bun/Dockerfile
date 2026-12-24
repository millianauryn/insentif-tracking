# Deployment Insetive Tracking: API Bun/Elysia + UI React dalam satu image.
# UI dibangun dulu di tahap client, lalu dilayani oleh server Bun yang sama (port 3012).

# ---- Tahap 1: build client React ----
FROM node:22-alpine AS client
WORKDIR /app/client
COPY client/package.json client/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY client/ ./
RUN npm run build

# ---- Tahap 2: server Bun ----
FROM oven/bun:1
WORKDIR /app
COPY server-bun/package.json server-bun/bun.lock ./server-bun/
RUN cd server-bun && bun install --frozen-lockfile
COPY server-bun/ ./server-bun/
COPY --from=client /app/client/dist /app/client/dist
WORKDIR /app/server-bun
ENV NODE_ENV=production
EXPOSE 3012
CMD ["bun", "src/index.ts"]
