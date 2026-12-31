# ---- Build Stage (Maya Rust Engine + Embedded Compact Dashboard) ----
FROM rust:1-slim-bookworm AS builder

WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends \
    pkg-config ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Cache dependency compilation
COPY maya-rs/Cargo.toml maya-rs/Cargo.lock* ./
RUN mkdir -p src static \
    && echo 'fn main() {}' > src/main.rs \
    && echo '<html></html>' > static/index.html \
    && cargo build --release || true \
    && rm -rf src static

# Copy actual Rust sources & embedded minimalist dashboard
COPY maya-rs/src ./src
COPY maya-rs/static ./static
RUN touch src/main.rs && cargo build --release

# ---- Runtime Stage (~40 MB total image, zero Node.js) ----
FROM debian:bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY --from=builder /app/target/release/maya-rs /usr/local/bin/maya-rs

EXPOSE 3000
ENV RUST_LOG=maya_rs=info,tower_http=warn,serenity=warn

CMD ["maya-rs"]
