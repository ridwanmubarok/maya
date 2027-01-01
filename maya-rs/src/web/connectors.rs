use std::time::{Duration, Instant};

use axum::{
    extract::{DefaultBodyLimit, Path, Query, State},
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    routing::{delete, get, post, put},
    Json, Router,
};
use chrono::Utc;
use serde::Deserialize;
use serde_json::json;
use serenity::all::{ChannelId, CreateAllowedMentions, CreateEmbed, CreateEmbedFooter, CreateMessage};

use crate::{
    bot::LiveEvent,
    db::connectors::{self, CreateConnector, UpdateConnector},
    error::AppError,
    web::state::AppState,
};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IngestField {
    pub name: String,
    pub value: String,
    #[serde(default = "default_inline")]
    pub inline: bool,
}

fn default_inline() -> bool {
    true
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IngestPayload {
    #[serde(default = "default_event_type")]
    pub event_type: String,
    pub title: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub player_name: Option<String>,
    #[serde(default)]
    pub player_id: Option<String>,
    #[serde(default)]
    pub server_id: Option<String>,
    #[serde(default)]
    pub thumbnail_url: Option<String>,
    #[serde(default)]
    pub color: Option<i32>,
    #[serde(default)]
    pub fields: Vec<IngestField>,
}

fn default_event_type() -> String {
    "activity".to_string()
}

#[derive(Deserialize)]
pub struct EventsQuery {
    pub limit: Option<i64>,
}

fn sanitize_mentions(input: &str) -> String {
    input
        .replace("@everyone", "@\u{200b}everyone")
        .replace("@here", "@\u{200b}here")
        .replace("<@&", "<@\u{200b}&")
}

fn truncate(input: &str, max_chars: usize) -> String {
    if input.chars().count() <= max_chars {
        input.to_string()
    } else {
        let mut s: String = input.chars().take(max_chars.saturating_sub(1)).collect();
        s.push('…');
        s
    }
}

fn check_rate_limit(state: &AppState, connector_id: &str, limit_per_min: i32) -> bool {
    let Ok(mut map) = state.connector_limits.lock() else {
        return true;
    };
    let now = Instant::now();
    let entry = map
        .entry(connector_id.to_string())
        .or_insert_with(|| (now, 0));

    if now.duration_since(entry.0) >= Duration::from_secs(60) {
        *entry = (now, 1);
        true
    } else if (entry.1 as i32) < limit_per_min.max(1) {
        entry.1 += 1;
        true
    } else {
        false
    }
}

fn build_ingest_path(base: &Option<String>, id: &str) -> String {
    match base {
        Some(b) => format!("{b}/api/connectors/ingest/{id}"),
        None => format!("/api/connectors/ingest/{id}"),
    }
}

/// Public ingest endpoint for Roblox (`HttpService:RequestAsync`) or any game server.
/// Secured via:
/// 1) Per-connector SHA-256 secret (`X-Maya-Key` or `Authorization: Bearer <key>`)
/// 2) Constant-time comparison (`subtle`)
/// 3) Optional Roblox Place ID allowlist checked against `Roblox-Id` header
/// 4) Per-connector per-minute rate limit
/// 5) Allowed-event filtering + strict Discord mention sanitization
async fn ingest_event(
    State(state): State<AppState>,
    Path(connector_id): Path<String>,
    headers: HeaderMap,
    Json(payload): Json<IngestPayload>,
) -> Result<impl IntoResponse, AppError> {
    let Some(conn) = connectors::get_connector(&state.pool, &connector_id).await? else {
        return Err(AppError::NotFound("Connector tidak ditemukan".into()));
    };

    if !conn.enabled {
        return Err(AppError::BadRequest("Connector sedang dinonaktifkan".into()));
    }

    // 1. Extract and verify secret key
    let provided_key = headers
        .get("x-maya-key")
        .or_else(|| headers.get(axum::http::header::AUTHORIZATION))
        .and_then(|v| v.to_str().ok())
        .map(|s| s.strip_prefix("Bearer ").unwrap_or(s).trim())
        .unwrap_or("");

    if provided_key.is_empty() || !connectors::verify_secret(provided_key, &conn.secret_hash) {
        return Err(AppError::Unauthorized);
    }

    // 2. Verify Roblox-Id header if allowlist is configured
    let roblox_place_id = headers
        .get("roblox-id")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string);

    let allowed_places: Vec<String> = conn
        .allowed_place_ids
        .split(',')
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();

    if !allowed_places.is_empty() {
        let matched = roblox_place_id
            .as_deref()
            .is_some_and(|pid| allowed_places.iter().any(|allowed| allowed == pid));
        if !matched {
            return Err(AppError::Unauthorized);
        }
    }

    // 3. Per-connector rate limiting
    if !check_rate_limit(&state, &conn.id, conn.rate_limit_per_min) {
        return Ok((
            StatusCode::TOO_MANY_REQUESTS,
            Json(json!({ "error": "Rate limit terlampaui, coba lagi sebentar" })),
        )
            .into_response());
    }

    // 4. Event type filtering
    let event_type = payload.event_type.trim().to_lowercase();
    let allowed_events: Vec<String> = conn
        .allowed_events
        .split(',')
        .map(|s| s.trim().to_lowercase())
        .filter(|s| !s.is_empty())
        .collect();

    let event_allowed = allowed_events.is_empty()
        || allowed_events.iter().any(|e| e == "*" || e == &event_type);

    let safe_title = truncate(&sanitize_mentions(payload.title.trim()), 200);
    if safe_title.is_empty() {
        return Err(AppError::BadRequest("Field title wajib diisi".into()));
    }

    if !event_allowed {
        let _ = connectors::record_connector_event(
            &state.pool,
            &conn.id,
            &conn.guild_id,
            &event_type,
            &safe_title,
            payload.player_name.as_deref(),
            roblox_place_id.as_deref(),
            "FILTERED",
        )
        .await;
        return Ok((
            StatusCode::ACCEPTED,
            Json(json!({ "ok": true, "status": "FILTERED" })),
        )
            .into_response());
    }

    // 5. Dispatch clean Discord Embed (mentions strictly disabled)
    let mut delivery_status = "LOGGED_ONLY";
    if let (Some(http), Ok(ch_id)) = (&state.discord_http, conn.channel_id.parse::<u64>()) {
        let color = payload.color.unwrap_or(conn.embed_color).clamp(0, 0xFFFFFF) as u32;
        let mut embed = CreateEmbed::new()
            .title(&safe_title)
            .color(color)
            .timestamp(serenity::all::Timestamp::from(Utc::now()))
            .footer(CreateEmbedFooter::new(format!(
                "{} · {} · {}",
                conn.name,
                conn.platform,
                event_type.to_uppercase()
            )));

        if let Some(desc) = payload.description.as_deref().filter(|s| !s.trim().is_empty()) {
            embed = embed.description(truncate(&sanitize_mentions(desc.trim()), 1800));
        }

        if let Some(player) = payload.player_name.as_deref().filter(|s| !s.trim().is_empty()) {
            let val = match payload.player_id.as_deref().filter(|s| !s.trim().is_empty()) {
                Some(pid) => format!("{} (`{}`)", sanitize_mentions(player), sanitize_mentions(pid)),
                None => sanitize_mentions(player),
            };
            embed = embed.field("Player", truncate(&val, 256), true);
        }

        if let Some(place) = roblox_place_id.as_deref() {
            embed = embed.field("Place ID", format!("`{place}`"), true);
        }

        if let Some(srv) = payload.server_id.as_deref().filter(|s| !s.trim().is_empty()) {
            embed = embed.field("Server", format!("`{}`", truncate(srv, 48)), true);
        }

        for f in payload.fields.iter().take(6) {
            let name = truncate(&sanitize_mentions(f.name.trim()), 100);
            let val = truncate(&sanitize_mentions(f.value.trim()), 512);
            if !name.is_empty() && !val.is_empty() {
                embed = embed.field(name, val, f.inline);
            }
        }

        if let Some(thumb) = payload
            .thumbnail_url
            .as_deref()
            .filter(|u| u.starts_with("https://"))
        {
            embed = embed.thumbnail(thumb);
        }

        let msg = CreateMessage::new()
            .embed(embed)
            .allowed_mentions(CreateAllowedMentions::new());

        match ChannelId::new(ch_id).send_message(http.as_ref(), msg).await {
            Ok(_) => delivery_status = "DELIVERED",
            Err(err) => {
                tracing::warn!(connector = %conn.id, channel = ch_id, error = ?err, "Failed to post connector embed");
                delivery_status = "DISCORD_ERROR";
            }
        }
    }

    let _ = connectors::record_connector_event(
        &state.pool,
        &conn.id,
        &conn.guild_id,
        &event_type,
        &safe_title,
        payload.player_name.as_deref(),
        roblox_place_id.as_deref(),
        delivery_status,
    )
    .await;

    let _ = state.events_tx.send(LiveEvent {
        event_type: format!("connector:{}", conn.platform.to_lowercase()),
        username: payload
            .player_name
            .unwrap_or_else(|| conn.name.clone()),
        action: safe_title,
        guild_id: conn.guild_id,
        timestamp: Utc::now().to_rfc3339(),
    });

    Ok((
        StatusCode::OK,
        Json(json!({ "ok": true, "status": delivery_status })),
    )
        .into_response())
}

// ---- Protected Dashboard CRUD ----

async fn list_connectors(
    State(state): State<AppState>,
    Path(guild_id): Path<String>,
) -> Result<impl IntoResponse, AppError> {
    let items = connectors::list_connectors(&state.pool, &guild_id).await?;
    Ok(Json(items))
}

async fn create_connector(
    State(state): State<AppState>,
    Path(guild_id): Path<String>,
    Json(body): Json<CreateConnector>,
) -> Result<impl IntoResponse, AppError> {
    if body.name.trim().is_empty() || body.channel_id.trim().is_empty() {
        return Err(AppError::BadRequest(
            "Nama connector dan Channel ID wajib diisi".into(),
        ));
    }
    let (connector, raw_secret) = connectors::create_connector(&state.pool, &guild_id, &body).await?;
    let ingest_url = build_ingest_path(&state.public_base_url, &connector.id);
    Ok((
        StatusCode::CREATED,
        Json(json!({
            "connector": connector,
            "secret": raw_secret,
            "ingestUrl": ingest_url
        })),
    ))
}

async fn update_connector(
    State(state): State<AppState>,
    Path((guild_id, id)): Path<(String, String)>,
    Json(body): Json<UpdateConnector>,
) -> Result<impl IntoResponse, AppError> {
    match connectors::update_connector(&state.pool, &guild_id, &id, &body).await? {
        Some(updated) => Ok(Json(updated)),
        None => Err(AppError::NotFound(format!("Connector {id}"))),
    }
}

async fn rotate_secret(
    State(state): State<AppState>,
    Path((guild_id, id)): Path<(String, String)>,
) -> Result<impl IntoResponse, AppError> {
    match connectors::rotate_connector_secret(&state.pool, &guild_id, &id).await? {
        Some((connector, raw_secret)) => {
            let ingest_url = build_ingest_path(&state.public_base_url, &connector.id);
            Ok(Json(json!({
                "connector": connector,
                "secret": raw_secret,
                "ingestUrl": ingest_url
            })))
        }
        None => Err(AppError::NotFound(format!("Connector {id}"))),
    }
}

async fn delete_connector(
    State(state): State<AppState>,
    Path((guild_id, id)): Path<(String, String)>,
) -> Result<impl IntoResponse, AppError> {
    let deleted = connectors::delete_connector(&state.pool, &guild_id, &id).await?;
    if let Ok(mut map) = state.connector_limits.lock() {
        map.remove(&id);
    }
    if deleted {
        Ok(StatusCode::NO_CONTENT)
    } else {
        Err(AppError::NotFound(format!("Connector {id}")))
    }
}

async fn list_events(
    State(state): State<AppState>,
    Path(guild_id): Path<String>,
    Query(q): Query<EventsQuery>,
) -> Result<impl IntoResponse, AppError> {
    let limit = q.limit.unwrap_or(40).clamp(1, 100);
    let rows = connectors::list_connector_events(&state.pool, &guild_id, limit).await?;
    Ok(Json(rows))
}

pub fn ingest_routes() -> Router<AppState> {
    Router::new()
        .route("/api/connectors/ingest/{connector_id}", post(ingest_event))
        .layer(DefaultBodyLimit::max(64 * 1024))
}

pub fn guild_routes() -> Router<AppState> {
    Router::new()
        .route(
            "/guilds/{guild_id}/connectors",
            get(list_connectors).post(create_connector),
        )
        .route(
            "/guilds/{guild_id}/connectors/{id}",
            put(update_connector).delete(delete_connector),
        )
        .route(
            "/guilds/{guild_id}/connectors/{id}/delete",
            post(delete_connector),
        )
        .route(
            "/guilds/{guild_id}/connectors/{id}/rotate",
            post(rotate_secret),
        )
        .route("/guilds/{guild_id}/connectors/events", get(list_events))
}
