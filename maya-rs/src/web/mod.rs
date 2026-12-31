pub mod connectors;
pub mod state;

use std::convert::Infallible;

use axum::{
    extract::{Path, Query, Request, State},
    http::{header, HeaderMap, StatusCode, Uri},
    middleware::{self, Next},
    response::{
        sse::{Event, KeepAlive, Sse},
        IntoResponse, Response,
    },
    routing::{delete, get, post, put},
    Json, Router,
};
use futures_util::stream::Stream;
use rust_embed::Embed;
use serde::Deserialize;
use serde_json::json;
use tokio_stream::{wrappers::BroadcastStream, StreamExt};
use tower_http::{cors::CorsLayer, trace::TraceLayer};

use crate::{
    db::{
        self,
        models::{CreateShopItem, GuildConfigPatch},
    },
    error::AppError,
    web::state::AppState,
};

#[derive(Embed)]
#[folder = "static/"]
struct Assets;

#[derive(Deserialize)]
struct LimitQuery {
    limit: Option<i64>,
}

#[derive(Deserialize)]
struct TokenQuery {
    token: Option<String>,
}

#[derive(Deserialize)]
struct OrderStatusPatch {
    status: String,
}

#[derive(Deserialize)]
struct AuthVerifyBody {
    passcode: String,
}

/// Auth middleware using Axum 0.8 `from_fn_with_state`
async fn auth_middleware(
    State(state): State<AppState>,
    headers: HeaderMap,
    req: Request,
    next: Next,
) -> Result<Response, StatusCode> {
    let raw = headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let token = raw.strip_prefix("Bearer ").unwrap_or(raw).trim();

    if !token.is_empty() && token == state.dashboard_password {
        Ok(next.run(req).await)
    } else {
        Err(StatusCode::UNAUTHORIZED)
    }
}

/// Health check (public)
async fn health(State(state): State<AppState>) -> impl IntoResponse {
    let uptime_secs = (chrono::Utc::now() - state.started_at).num_seconds();
    Json(json!({
        "status": "ok",
        "engine": "maya-rs",
        "botEnabled": state.bot_enabled,
        "publicBaseUrl": state.public_base_url,
        "uptimeSeconds": uptime_secs
    }))
}

/// Verify passcode from login overlay (public)
async fn verify_auth(
    State(state): State<AppState>,
    Json(body): Json<AuthVerifyBody>,
) -> Result<impl IntoResponse, AppError> {
    if body.passcode == state.dashboard_password {
        Ok(Json(json!({ "ok": true })))
    } else {
        Err(AppError::Unauthorized)
    }
}

/// Live SSE event stream for compact dashboard activity feed
async fn events_sse(
    State(state): State<AppState>,
    Query(q): Query<TokenQuery>,
) -> Result<Sse<impl Stream<Item = Result<Event, Infallible>>>, StatusCode> {
    if q.token.as_deref() != Some(state.dashboard_password.as_str()) {
        return Err(StatusCode::UNAUTHORIZED);
    }
    let rx = state.events_tx.subscribe();
    let stream = BroadcastStream::new(rx).filter_map(|msg| match msg {
        Ok(ev) => serde_json::to_string(&ev)
            .ok()
            .map(|data| Ok(Event::default().event("activity").data(data))),
        Err(_) => None,
    });
    Ok(Sse::new(stream).keep_alive(KeepAlive::default()))
}

async fn list_guilds(State(state): State<AppState>) -> Result<impl IntoResponse, AppError> {
    let mut name_map = std::collections::HashMap::<String, String>::new();
    let mut ordered_ids = Vec::<String>::new();

    if let Some(http) = &state.discord_http {
        if let Ok(discord_guilds) = http.get_guilds(None, Some(100)).await {
            for g in discord_guilds {
                let id = g.id.get().to_string();
                name_map.insert(id.clone(), g.name);
                ordered_ids.push(id);
            }
        }
    }

    let db_guilds = db::list_guilds(&state.pool).await?;
    for g in db_guilds {
        if !name_map.contains_key(&g.guild_id) {
            ordered_ids.push(g.guild_id);
        }
    }

    let result: Vec<serde_json::Value> = ordered_ids
        .into_iter()
        .map(|id| {
            let name = name_map
                .get(&id)
                .cloned()
                .unwrap_or_else(|| format!("Server {id}"));
            json!({ "guildId": id, "name": name })
        })
        .collect();

    Ok(Json(result))
}

async fn get_guild_config(
    State(state): State<AppState>,
    Path(guild_id): Path<String>,
) -> Result<impl IntoResponse, AppError> {
    let cfg = db::get_or_create_guild_config(&state.pool, &guild_id).await?;
    Ok(Json(cfg))
}

async fn update_guild_config(
    State(state): State<AppState>,
    Path(guild_id): Path<String>,
    Json(patch): Json<GuildConfigPatch>,
) -> Result<impl IntoResponse, AppError> {
    let cfg = db::update_guild_config(&state.pool, &guild_id, &patch).await?;
    Ok(Json(cfg))
}

async fn get_guild_overview(
    State(state): State<AppState>,
    Path(guild_id): Path<String>,
) -> Result<impl IntoResponse, AppError> {
    let stats = db::get_overview_stats(&state.pool, &guild_id).await?;
    Ok(Json(stats))
}

async fn get_warnings(
    State(state): State<AppState>,
    Path(guild_id): Path<String>,
) -> Result<impl IntoResponse, AppError> {
    let items = db::get_warnings(&state.pool, &guild_id).await?;
    Ok(Json(items))
}

async fn delete_warning(
    State(state): State<AppState>,
    Path((_guild_id, id)): Path<(String, i32)>,
) -> Result<impl IntoResponse, AppError> {
    let deleted = db::delete_warning(&state.pool, id).await?;
    if deleted {
        Ok(StatusCode::NO_CONTENT)
    } else {
        Err(AppError::NotFound(format!("Warning {id}")))
    }
}

async fn get_leaderboard(
    State(state): State<AppState>,
    Path(guild_id): Path<String>,
    Query(q): Query<LimitQuery>,
) -> Result<impl IntoResponse, AppError> {
    let limit = q.limit.unwrap_or(25).clamp(1, 100);
    let rows = db::get_leaderboard(&state.pool, &guild_id, limit).await?;
    Ok(Json(rows))
}

async fn get_economy(
    State(state): State<AppState>,
    Path(guild_id): Path<String>,
    Query(q): Query<LimitQuery>,
) -> Result<impl IntoResponse, AppError> {
    let limit = q.limit.unwrap_or(25).clamp(1, 100);
    let rows = db::get_economy_scores(&state.pool, &guild_id, limit).await?;
    Ok(Json(rows))
}

async fn get_shop_items(
    State(state): State<AppState>,
    Path(guild_id): Path<String>,
) -> Result<impl IntoResponse, AppError> {
    let items = db::get_shop_items(&state.pool, &guild_id).await?;
    Ok(Json(items))
}

async fn create_shop_item(
    State(state): State<AppState>,
    Path(guild_id): Path<String>,
    Json(body): Json<CreateShopItem>,
) -> Result<impl IntoResponse, AppError> {
    if body.title.trim().is_empty() || body.price_rtk < 0 {
        return Err(AppError::BadRequest("Judul wajib diisi dan harga >= 0".into()));
    }
    let item = db::create_shop_item(&state.pool, &guild_id, &body).await?;
    Ok((StatusCode::CREATED, Json(item)))
}

async fn delete_shop_item(
    State(state): State<AppState>,
    Path((_guild_id, id)): Path<(String, i32)>,
) -> Result<impl IntoResponse, AppError> {
    let deleted = db::delete_shop_item(&state.pool, id).await?;
    if deleted {
        Ok(StatusCode::NO_CONTENT)
    } else {
        Err(AppError::NotFound(format!("Shop item {id}")))
    }
}

async fn get_shop_orders(
    State(state): State<AppState>,
    Path(guild_id): Path<String>,
) -> Result<impl IntoResponse, AppError> {
    let orders = db::get_shop_orders(&state.pool, &guild_id).await?;
    Ok(Json(orders))
}

async fn patch_shop_order(
    State(state): State<AppState>,
    Path((_guild_id, order_id)): Path<(String, String)>,
    Json(body): Json<OrderStatusPatch>,
) -> Result<impl IntoResponse, AppError> {
    let status = body.status.to_uppercase();
    if !matches!(status.as_str(), "PENDING" | "APPROVED" | "REJECTED") {
        return Err(AppError::BadRequest("Status tidak valid".into()));
    }
    let updated = db::update_order_status(&state.pool, &order_id, &status).await?;
    if updated {
        Ok(Json(json!({ "ok": true, "status": status })))
    } else {
        Err(AppError::NotFound(format!("Order {order_id}")))
    }
}

async fn get_menfess(
    State(state): State<AppState>,
    Path(guild_id): Path<String>,
) -> Result<impl IntoResponse, AppError> {
    let logs = db::get_menfess_logs(&state.pool, &guild_id).await?;
    Ok(Json(logs))
}

async fn adjust_economy(
    State(state): State<AppState>,
    Path(guild_id): Path<String>,
    Json(body): Json<db::models::AdjustEconomyBody>,
) -> Result<impl IntoResponse, AppError> {
    if body.user_id.trim().is_empty() || body.delta == 0 {
        return Err(AppError::BadRequest("User ID dan nominal perubahan wajib diisi".into()));
    }
    let updated = db::adjust_economy_score(
        &state.pool,
        &guild_id,
        body.user_id.trim(),
        body.username.trim(),
        body.delta,
    )
    .await?;
    Ok(Json(updated))
}

async fn send_embed(
    State(state): State<AppState>,
    Path(_guild_id): Path<String>,
    Json(body): Json<db::models::SendEmbedBody>,
) -> Result<impl IntoResponse, AppError> {
    if body.channel_id.trim().is_empty() || body.title.trim().is_empty() {
        return Err(AppError::BadRequest("Channel ID dan Judul Embed wajib diisi".into()));
    }
    let Some(http) = &state.discord_http else {
        return Err(AppError::BadRequest("Bot Discord belum aktif".into()));
    };
    let ch_id = body
        .channel_id
        .trim()
        .parse::<u64>()
        .map_err(|_| AppError::BadRequest("Channel ID harus berupa angka".into()))?;

    let color_hex = body
        .color
        .as_deref()
        .unwrap_or("#6366f1")
        .trim()
        .trim_start_matches('#');
    let color = u32::from_str_radix(color_hex, 16).unwrap_or(0x6366F1);

    let mut embed = serenity::all::CreateEmbed::new()
        .title(body.title.trim())
        .description(body.description.trim())
        .color(color)
        .timestamp(serenity::all::Timestamp::from(chrono::Utc::now()));

    if let Some(img) = body.image_url.as_deref().map(str::trim).filter(|s| s.starts_with("http")) {
        embed = embed.image(img);
    }
    if let Some(footer) = body.footer.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        embed = embed.footer(serenity::all::CreateEmbedFooter::new(footer));
    }

    let msg = serenity::all::CreateMessage::new().embed(embed);
    serenity::all::ChannelId::new(ch_id)
        .send_message(http.as_ref(), msg)
        .await
        .map_err(|e| AppError::BadRequest(format!("Gagal kirim ke Discord: {e}")))?;

    Ok(Json(json!({ "ok": true })))
}

async fn get_mabar(
    State(state): State<AppState>,
    Path(guild_id): Path<String>,
) -> Result<impl IntoResponse, AppError> {
    let rows = db::get_mabar_sessions(&state.pool, &guild_id).await?;
    Ok(Json(rows))
}

async fn close_mabar(
    State(state): State<AppState>,
    Path((guild_id, id)): Path<(String, String)>,
) -> Result<impl IntoResponse, AppError> {
    if db::update_mabar_status(&state.pool, &guild_id, &id, "CLOSED").await? {
        Ok(Json(json!({ "ok": true, "status": "CLOSED" })))
    } else {
        Err(AppError::NotFound(format!("Mabar {id}")))
    }
}

async fn get_reaction_roles(
    State(state): State<AppState>,
    Path(guild_id): Path<String>,
) -> Result<impl IntoResponse, AppError> {
    let rows = db::get_reaction_role_menus(&state.pool, &guild_id).await?;
    Ok(Json(rows))
}

async fn delete_reaction_role(
    State(state): State<AppState>,
    Path((guild_id, id)): Path<(String, String)>,
) -> Result<impl IntoResponse, AppError> {
    if db::delete_reaction_role_menu(&state.pool, &guild_id, &id).await? {
        Ok(StatusCode::NO_CONTENT)
    } else {
        Err(AppError::NotFound(format!("ReactionRole {id}")))
    }
}

async fn get_ai_history(
    State(state): State<AppState>,
    Path(guild_id): Path<String>,
    Query(q): Query<LimitQuery>,
) -> Result<impl IntoResponse, AppError> {
    let limit = q.limit.unwrap_or(40).clamp(1, 100);
    let rows = db::get_ai_history(&state.pool, &guild_id, limit).await?;
    Ok(Json(rows))
}

async fn reset_ai_history(
    State(state): State<AppState>,
    Path(guild_id): Path<String>,
) -> Result<impl IntoResponse, AppError> {
    let deleted = db::clear_ai_history(&state.pool, &guild_id).await?;
    Ok(Json(json!({ "ok": true, "deleted": deleted })))
}

/// Embedded static asset handler (zero external CDN or disk read required)
async fn static_handler(uri: Uri) -> impl IntoResponse {
    let path = uri.path().trim_start_matches('/');
    let requested = if path.is_empty() || path == "dashboard" {
        "index.html"
    } else {
        path
    };

    if let Some(file) = Assets::get(requested) {
        let mime = mime_guess::from_path(requested).first_or_octet_stream();
        return (
            StatusCode::OK,
            [(header::CONTENT_TYPE, mime.as_ref().to_string())],
            file.data,
        )
            .into_response();
    }

    match Assets::get("index.html") {
        Some(index) => (
            StatusCode::OK,
            [(header::CONTENT_TYPE, "text/html; charset=utf-8".to_string())],
            index.data,
        )
            .into_response(),
        None => (StatusCode::NOT_FOUND, "Dashboard asset missing").into_response(),
    }
}

pub fn build_router(state: AppState) -> Router {
    let protected_api = Router::new()
        .route("/guilds", get(list_guilds))
        .route(
            "/guilds/{guild_id}/config",
            get(get_guild_config).put(update_guild_config),
        )
        .route("/guilds/{guild_id}/overview", get(get_guild_overview))
        .route("/guilds/{guild_id}/warnings", get(get_warnings))
        .route("/guilds/{guild_id}/warnings/{id}", delete(delete_warning))
        .route("/guilds/{guild_id}/leaderboard", get(get_leaderboard))
        .route("/guilds/{guild_id}/economy", get(get_economy))
        .route("/guilds/{guild_id}/economy/adjust", post(adjust_economy))
        .route("/guilds/{guild_id}/send-embed", post(send_embed))
        .route("/guilds/{guild_id}/mabar", get(get_mabar))
        .route("/guilds/{guild_id}/mabar/{id}/close", post(close_mabar))
        .route("/guilds/{guild_id}/reaction-roles", get(get_reaction_roles))
        .route(
            "/guilds/{guild_id}/reaction-roles/{id}",
            delete(delete_reaction_role),
        )
        .route(
            "/guilds/{guild_id}/ai/history",
            get(get_ai_history).delete(reset_ai_history),
        )
        .route(
            "/guilds/{guild_id}/shop/items",
            get(get_shop_items).post(create_shop_item),
        )
        .route(
            "/guilds/{guild_id}/shop/items/{id}",
            delete(delete_shop_item),
        )
        .route("/guilds/{guild_id}/shop/orders", get(get_shop_orders))
        .route(
            "/guilds/{guild_id}/shop/orders/{order_id}",
            put(patch_shop_order),
        )
        .route("/guilds/{guild_id}/menfess", get(get_menfess))
        .merge(connectors::guild_routes())
        .route_layer(middleware::from_fn_with_state(
            state.clone(),
            auth_middleware,
        ));

    Router::new()
        .route("/api/health", get(health))
        .route("/api/auth/verify", post(verify_auth))
        .route("/api/events", get(events_sse))
        .merge(connectors::ingest_routes())
        .nest("/api", protected_api)
        .fallback(static_handler)
        .layer(CorsLayer::permissive())
        .layer(TraceLayer::new_for_http())
        .with_state(state)
}
