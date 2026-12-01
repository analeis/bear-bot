# syntax=docker/dockerfile:1

FROM oven/bun:1.4-alpine

ENV NODE_ENV=production DATABASE_PATH=/app/data/bear-bot.db
WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production --ignore-scripts \
    && rm -rf /root/.bun/install/cache \
    && mkdir -p /app/data \
    && chown bun:bun /app/data
COPY src ./src
VOLUME ["/app/data"]

USER bun
ENTRYPOINT ["bun", "src/index.ts"]
