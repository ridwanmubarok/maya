use chrono::{NaiveDateTime, Utc};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::{FromRow, PgPool};
use subtle::ConstantTimeEq;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct GameConnector {
    pub id: String,
    #[sqlx(rename = "guildId")]
    pub guild_id: String,
    pub name: String,
    pub platform: String,
    #[sqlx(rename = "channelId")]
    pub channel_id: String,
    #[serde(skip_serializing)]
    #[sqlx(rename = "secretHash")]
    pub secret_hash: String,
    #[sqlx(rename = "secretPrefix")]
    pub secret_prefix: String,
    #[sqlx(rename = "allowedPlaceIds")]
    pub allowed_place_ids: String,
    #[sqlx(rename = "allowedEvents")]
    pub allowed_events: String,
    #[sqlx(rename = "embedColor")]
    pub embed_color: i32,
    #[sqlx(rename = "rateLimitPerMin")]
    pub rate_limit_per_min: i32,
    pub enabled: bool,
    #[sqlx(rename = "totalEvents")]
    pub total_events: i64,
    #[sqlx(rename = "lastEventAt")]
    pub last_event_at: Option<NaiveDateTime>,
    #[sqlx(rename = "createdAt")]
    pub created_at: NaiveDateTime,
}

#[derive(Debug, Clone, Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct GameConnectorEvent {
    pub id: i32,
    #[sqlx(rename = "connectorId")]
    pub connector_id: String,
    #[sqlx(rename = "guildId")]
    pub guild_id: String,
    #[sqlx(rename = "eventType")]
    pub event_type: String,
    pub title: String,
    #[sqlx(rename = "playerName")]
    pub player_name: Option<String>,
    #[sqlx(rename = "placeId")]
    pub place_id: Option<String>,
    pub status: String,
    #[sqlx(rename = "createdAt")]
    pub created_at: NaiveDateTime,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateConnector {
    pub name: String,
    #[serde(default = "default_platform")]
    pub platform: String,
    pub channel_id: String,
    #[serde(default)]
    pub allowed_place_ids: String,
    #[serde(default = "default_events")]
    pub allowed_events: String,
    #[serde(default = "default_color")]
    pub embed_color: i32,
    #[serde(default = "default_rate")]
    pub rate_limit_per_min: i32,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateConnector {
    pub name: Option<String>,
    pub channel_id: Option<String>,
    pub allowed_place_ids: Option<String>,
    pub allowed_events: Option<String>,
    pub embed_color: Option<i32>,
    pub rate_limit_per_min: Option<i32>,
    pub enabled: Option<bool>,
}

fn default_platform() -> String {
    "ROBLOX".to_string()
}
fn default_events() -> String {
    "*".to_string()
}
fn default_color() -> i32 {
    0x6366F1
}
fn default_rate() -> i32 {
    30
}

pub fn generate_secret() -> (String, String, String) {
    let raw = format!(
        "maya_c_{}{}",
        Uuid::new_v4().simple(),
        Uuid::new_v4().simple()
    );
    let prefix = format!("{}...", &raw[..14]);
    let hash = hash_secret(&raw);
    (raw, prefix, hash)
}

pub fn hash_secret(secret: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(secret.as_bytes());
    hex::encode(hasher.finalize())
}

pub fn verify_secret(provided: &str, stored_hash: &str) -> bool {
    let computed = hash_secret(provided);
    if computed.len() != stored_hash.len() {
        return false;
    }
    computed.as_bytes().ct_eq(stored_hash.as_bytes()).into()
}

pub async fn ensure_connector_tables(pool: &PgPool) -> Result<(), sqlx::Error> {
    sqlx::query(
        r#"
        CREATE TABLE IF NOT EXISTS "GameConnector" (
            id TEXT PRIMARY KEY,
            "guildId" TEXT NOT NULL,
            name TEXT NOT NULL,
            platform TEXT NOT NULL DEFAULT 'ROBLOX',
            "channelId" TEXT NOT NULL,
            "secretHash" TEXT NOT NULL,
            "secretPrefix" TEXT NOT NULL,
            "allowedPlaceIds" TEXT NOT NULL DEFAULT '',
            "allowedEvents" TEXT NOT NULL DEFAULT '*',
            "embedColor" INTEGER NOT NULL DEFAULT 6514417,
            "rateLimitPerMin" INTEGER NOT NULL DEFAULT 30,
            enabled BOOLEAN NOT NULL DEFAULT true,
            "totalEvents" BIGINT NOT NULL DEFAULT 0,
            "lastEventAt" TIMESTAMP(3),
            "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
        "#,
    )
    .execute(pool)
    .await?;

    sqlx::query(
        r#"
        CREATE TABLE IF NOT EXISTS "GameConnectorEvent" (
            id SERIAL PRIMARY KEY,
            "connectorId" TEXT NOT NULL REFERENCES "GameConnector"(id) ON DELETE CASCADE,
            "guildId" TEXT NOT NULL,
            "eventType" TEXT NOT NULL,
            title TEXT NOT NULL,
            "playerName" TEXT,
            "placeId" TEXT,
            status TEXT NOT NULL DEFAULT 'DELIVERED',
            "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
        "#,
    )
    .execute(pool)
    .await?;

    sqlx::query(
        r#"CREATE INDEX IF NOT EXISTS "idx_game_connector_guild" ON "GameConnector"("guildId")"#,
    )
    .execute(pool)
    .await?;
    sqlx::query(
        r#"CREATE INDEX IF NOT EXISTS "idx_game_connector_event_guild" ON "GameConnectorEvent"("guildId", "createdAt" DESC)"#,
    )
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn list_connectors(
    pool: &PgPool,
    guild_id: &str,
) -> Result<Vec<GameConnector>, sqlx::Error> {
    sqlx::query_as::<_, GameConnector>(
        r#"SELECT * FROM "GameConnector" WHERE "guildId" = $1 ORDER BY "createdAt" DESC"#,
    )
    .bind(guild_id)
    .fetch_all(pool)
    .await
}

pub async fn get_connector(
    pool: &PgPool,
    id: &str,
) -> Result<Option<GameConnector>, sqlx::Error> {
    sqlx::query_as::<_, GameConnector>(r#"SELECT * FROM "GameConnector" WHERE id = $1"#)
        .bind(id)
        .fetch_optional(pool)
        .await
}

pub async fn create_connector(
    pool: &PgPool,
    guild_id: &str,
    input: &CreateConnector,
) -> Result<(GameConnector, String), sqlx::Error> {
    let id = format!("conn_{}", &Uuid::new_v4().simple().to_string()[..12]);
    let (raw_secret, prefix, hash) = generate_secret();
    let now = Utc::now().naive_utc();
    let platform = input.platform.trim().to_uppercase();
    let rate = input.rate_limit_per_min.clamp(1, 300);

    let row = sqlx::query_as::<_, GameConnector>(
        r#"
        INSERT INTO "GameConnector" (
            id, "guildId", name, platform, "channelId", "secretHash", "secretPrefix",
            "allowedPlaceIds", "allowedEvents", "embedColor", "rateLimitPerMin",
            enabled, "totalEvents", "createdAt"
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, true, 0, $12)
        RETURNING *
        "#,
    )
    .bind(&id)
    .bind(guild_id)
    .bind(input.name.trim())
    .bind(if platform.is_empty() { "ROBLOX" } else { &platform })
    .bind(input.channel_id.trim())
    .bind(&hash)
    .bind(&prefix)
    .bind(input.allowed_place_ids.trim())
    .bind(if input.allowed_events.trim().is_empty() { "*" } else { input.allowed_events.trim() })
    .bind(input.embed_color)
    .bind(rate)
    .bind(now)
    .fetch_one(pool)
    .await?;

    Ok((row, raw_secret))
}

pub async fn update_connector(
    pool: &PgPool,
    guild_id: &str,
    id: &str,
    patch: &UpdateConnector,
) -> Result<Option<GameConnector>, sqlx::Error> {
    sqlx::query_as::<_, GameConnector>(
        r#"
        UPDATE "GameConnector" SET
            name = COALESCE($3, name),
            "channelId" = COALESCE($4, "channelId"),
            "allowedPlaceIds" = COALESCE($5, "allowedPlaceIds"),
            "allowedEvents" = COALESCE($6, "allowedEvents"),
            "embedColor" = COALESCE($7, "embedColor"),
            "rateLimitPerMin" = COALESCE($8, "rateLimitPerMin"),
            enabled = COALESCE($9, enabled)
        WHERE id = $1 AND "guildId" = $2
        RETURNING *
        "#,
    )
    .bind(id)
    .bind(guild_id)
    .bind(patch.name.as_deref().map(str::trim))
    .bind(patch.channel_id.as_deref().map(str::trim))
    .bind(patch.allowed_place_ids.as_deref().map(str::trim))
    .bind(patch.allowed_events.as_deref().map(str::trim))
    .bind(patch.embed_color)
    .bind(patch.rate_limit_per_min.map(|r| r.clamp(1, 300)))
    .bind(patch.enabled)
    .fetch_optional(pool)
    .await
}

pub async fn rotate_connector_secret(
    pool: &PgPool,
    guild_id: &str,
    id: &str,
) -> Result<Option<(GameConnector, String)>, sqlx::Error> {
    let (raw_secret, prefix, hash) = generate_secret();
    let row = sqlx::query_as::<_, GameConnector>(
        r#"
        UPDATE "GameConnector"
        SET "secretHash" = $3, "secretPrefix" = $4
        WHERE id = $1 AND "guildId" = $2
        RETURNING *
        "#,
    )
    .bind(id)
    .bind(guild_id)
    .bind(&hash)
    .bind(&prefix)
    .fetch_optional(pool)
    .await?;

    Ok(row.map(|c| (c, raw_secret)))
}

pub async fn delete_connector(
    pool: &PgPool,
    guild_id: &str,
    id: &str,
) -> Result<bool, sqlx::Error> {
    let _ = sqlx::query(
        r#"DELETE FROM "GameConnectorEvent" WHERE "connectorId" = $1 AND "guildId" = $2"#,
    )
    .bind(id)
    .bind(guild_id)
    .execute(pool)
    .await;

    let res = sqlx::query(r#"DELETE FROM "GameConnector" WHERE id = $1 AND "guildId" = $2"#)
        .bind(id)
        .bind(guild_id)
        .execute(pool)
        .await?;
    Ok(res.rows_affected() > 0)
}

pub async fn record_connector_event(
    pool: &PgPool,
    connector_id: &str,
    guild_id: &str,
    event_type: &str,
    title: &str,
    player_name: Option<&str>,
    place_id: Option<&str>,
    status: &str,
) -> Result<(), sqlx::Error> {
    let now = Utc::now().naive_utc();
    sqlx::query(
        r#"
        INSERT INTO "GameConnectorEvent"
            ("connectorId", "guildId", "eventType", title, "playerName", "placeId", status, "createdAt")
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        "#,
    )
    .bind(connector_id)
    .bind(guild_id)
    .bind(event_type)
    .bind(title)
    .bind(player_name)
    .bind(place_id)
    .bind(status)
    .bind(now)
    .execute(pool)
    .await?;

    sqlx::query(
        r#"
        UPDATE "GameConnector"
        SET "totalEvents" = "totalEvents" + 1, "lastEventAt" = $2
        WHERE id = $1
        "#,
    )
    .bind(connector_id)
    .bind(now)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn list_connector_events(
    pool: &PgPool,
    guild_id: &str,
    limit: i64,
) -> Result<Vec<GameConnectorEvent>, sqlx::Error> {
    sqlx::query_as::<_, GameConnectorEvent>(
        r#"
        SELECT * FROM "GameConnectorEvent"
        WHERE "guildId" = $1
        ORDER BY "createdAt" DESC
        LIMIT $2
        "#,
    )
    .bind(guild_id)
    .bind(limit)
    .fetch_all(pool)
    .await
}
