# ---- Stage 1: Build Maya Rust Dashboard & Game Connector ----
FROM rust:1-slim-bookworm AS rust-builder

WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends \
    pkg-config ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY maya-rs/Cargo.toml maya-rs/Cargo.lock* ./
RUN mkdir -p src static \
    && echo 'fn main() {}' > src/main.rs \
    && echo '<html></html>' > static/index.html \
    && cargo build --release || true \
    && rm -rf src static

COPY maya-rs/src ./src
COPY maya-rs/static ./static
RUN touch src/main.rs && cargo build --release

# ---- Stage 2: Build Full Maya Node.js Discord Bot (Voice, Gemini Live, Slash Commands) ----
FROM node:22-slim AS node-builder

WORKDIR /usr/src/app
RUN apt-get update && apt-get install -y --no-install-recommends \
    openssl python3 make g++ ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
COPY prisma ./prisma/
RUN --mount=type=cache,target=/root/.npm npm install --include=dev
COPY . .
RUN npm run db:generate && npm run build
RUN --mount=type=cache,target=/root/.npm npm prune --omit=dev

# ---- Stage 3: Hybrid Runtime (Node.js Full Discord Bot + Rust Dashboard/Connectors) ----
FROM node:22-slim

WORKDIR /usr/src/app
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg python3 openssl ca-certificates curl \
    && curl -L https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp \
    && chmod a+rx /usr/local/bin/yt-dlp \
    && rm -rf /var/lib/apt/lists/*

COPY --from=rust-builder /app/target/release/maya-rs /usr/local/bin/maya-rs
COPY package*.json ./
COPY prisma ./prisma/
COPY --from=node-builder /usr/src/app/node_modules ./node_modules
COPY --from=node-builder /usr/src/app/dist ./dist
COPY --from=node-builder /usr/src/app/bin ./bin
COPY --from=node-builder /usr/src/app/assets ./assets

RUN printf '#!/bin/sh\nset -e\nPORT=3001 DISABLE_DISCORD_BOT=true maya-rs &\nMAYA_RS_PID=$!\ntrap "kill $MAYA_RS_PID 2>/dev/null || true" INT TERM\nMAYA_RS_PORT=3001 exec node dist/bot.js\n' > /usr/local/bin/start-maya.sh \
    && chmod +x /usr/local/bin/start-maya.sh

EXPOSE 3000
ENV RUST_LOG=maya_rs=info,tower_http=warn,serenity=warn

CMD ["/usr/local/bin/start-maya.sh"]
