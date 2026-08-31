# Build self-hosted (não serverless): processo Node persistente, necessário
# para o driver nativo do SQL Server, o histórico em SQLite e o cache/lock
# de varredura em memória do servidor.

FROM node:22-bookworm-slim AS builder
WORKDIR /app

# better-sqlite3 compila um binário nativo no install.
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

FROM node:22-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV HISTORY_DB_PATH=/app/data/historico.db

COPY --from=builder /app/public ./public
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static

RUN mkdir -p /app/data
VOLUME ["/app/data"]

EXPOSE 3000
CMD ["node", "server.js"]
