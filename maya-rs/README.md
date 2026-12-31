# maya-rs

Porting ringan & cepat **Maya Discord Bot** ke **Rust** (`serenity 0.12.5` + `axum 0.8.9` + `sqlx 0.8.6` + `tokio 1.55.1`), dilengkapi web dashboard **compact & minimalis** zero-CDN yang ter-embed langsung ke dalam satu binary via `rust-embed`.

## Kenapa Ringan
- Satu binary release (`opt-level = 3`, `lto = "thin"`, `strip = true`), tanpa runtime Node.js/Prisma/Tailwind CDN.
- Stack TLS tunggal (`rustls` + `ring`) dan satu versi `reqwest 0.12.28` di seluruh dependency tree.
- Dashboard ~20 KB menggantikan `dashboard.html` (154 KB) + 20 file JS terpisah (~153 KB) + CDN eksternal.
- Target RAM Docker dibatasi `128m`.

## Menjalankan Lokal
1. Salin folder `maya-rs/` ke `/Users/amubhya/workspace/maya/maya-rs/`.
2. Pasang Rust (`>= 1.85`):
   ```bash
   curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
   ```
3. Salin environment:
   ```bash
   cp .env.example .env
   ```
   Pastikan `DATABASE_URL` mengarah ke database PostgreSQL Maya yang sudah ada (schema Prisma tetap dipakai tanpa migrasi merusak).
4. Verifikasi & jalankan:
   ```bash
   cargo check
   cargo run --release
   ```
5. Buka `http://localhost:3000` dan login dengan `DASHBOARD_PASSWORD`.

## Struktur
- `src/main.rs` — Startup tracing, PostgreSQL pool, scheduler, Serenity bot, Axum server + graceful shutdown.
- `src/config.rs` — Konfigurasi environment.
- `src/error.rs` — `AppError` terpusat (`IntoResponse`).
- `src/db/models.rs` — Pemetaan `sqlx::FromRow` yang cocok dengan kolom Prisma (`TIMESTAMP(3)` -> `chrono::NaiveDateTime`).
- `src/db/mod.rs` — Query PostgreSQL (`GuildConfig`, `WarnLog`, `UserLevel`, `TriviaScore`, `ShopItem`, `ShopOrder`, `MenfessLog`, `AnalyticsLog`).
- `src/bot/mod.rs` — Event handler `serenity 0.12.5` (welcome embed, automod strike + timeout, XP leveling cooldown 60s, `!ping`).
- `src/scheduler/mod.rs` — Cron 6-field (`tokio-cron-scheduler 0.15.1`).
- `src/web/mod.rs` — API Axum `0.8.9` (`/{id}` route syntax), auth middleware `from_fn_with_state`, SSE `/api/events`, embedded static asset fallback.
- `static/index.html` — Dashboard compact & minimalis (`Cmd+K` command palette, inline SVG sparkline, live embed preview).

## Catatan Fase Lanjutan
- **Voice AI (DAVE E2EE + Gemini Live Voice)** sengaja belum dipaksakan di fase inti ini karena dukungan bidirectional receive audio + E2EE di ekosistem Rust masih kurang matang dibanding Node.js. Jalankan tetap di service Node lama sementara inti bot & dashboard berpindah ke `maya-rs`, atau evaluasi migrasi `songbird` pada fase berikutnya.
- Fitur game interaktif (`Werewolf`, `DnD`, `ToD`, `Tebak`) dan slash commands tambahan siap dilanjutkan per modul di `src/bot/` dan `src/db/`.
