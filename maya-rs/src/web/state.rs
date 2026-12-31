use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::Instant,
};

use serenity::http::Http;
use sqlx::PgPool;
use tokio::sync::broadcast;

use crate::bot::LiveEvent;

#[derive(Clone)]
pub struct AppState {
    pub pool: PgPool,
    pub dashboard_password: String,
    pub public_base_url: Option<String>,
    pub bot_enabled: bool,
    pub started_at: chrono::DateTime<chrono::Utc>,
    pub events_tx: broadcast::Sender<LiveEvent>,
    pub discord_http: Option<Arc<Http>>,
    /// Per-connector 60-second sliding counter: connector_id -> (window_start, count)
    pub connector_limits: Arc<Mutex<HashMap<String, (Instant, u32)>>>,
}
