mod bot;
mod config;
mod db;
mod error;
mod scheduler;
mod web;

use std::{
    collections::HashMap,
    net::SocketAddr,
    sync::{Arc, Mutex},
};
use tokio::sync::broadcast;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

use crate::{config::Config, web::state::AppState};

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::registry()
        .with(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "maya_rs=info,tower_http=warn,serenity=warn".into()),
        )
        .with(tracing_subscriber::fmt::layer().compact())
        .init();

    let cfg = Config::from_env();
    tracing::info!(port = cfg.port, bot_disabled = cfg.disable_discord_bot, "Starting maya-rs");

    let pool = db::connect_pool(&cfg.database_url).await?;
    db::connectors::ensure_connector_tables(&pool).await?;
    tracing::info!("Connected to PostgreSQL & verified connector tables");

    let (events_tx, _) = broadcast::channel(128);

    // Always build REST Http client if token exists; only open Gateway if bot_enabled
    let mut discord_http = if !cfg.discord_token.is_empty() {
        Some(Arc::new(serenity::http::Http::new(&cfg.discord_token)))
    } else {
        None
    };

    let bot_enabled = !cfg.disable_discord_bot && !cfg.discord_token.is_empty();
    let mut sched = if bot_enabled {
        Some(scheduler::start_scheduler(pool.clone()).await?)
    } else {
        None
    };

    if bot_enabled {
        match bot::build_client(&cfg.discord_token, pool.clone(), events_tx.clone()).await {
            Ok(mut client) => {
                discord_http = Some(client.http.clone());
                tokio::spawn(async move {
                    if let Err(err) = client.start().await {
                        tracing::error!(error = %err, "Discord client exited with error");
                    }
                });
            }
            Err(err) => {
                tracing::error!(error = %err, "Failed to build Discord client");
            }
        }
    } else {
        tracing::info!("Discord Gateway handled by Node bot (REST Http client active for dashboard & connectors)");
    }

    let state = AppState {
        pool,
        dashboard_password: cfg.dashboard_password,
        public_base_url: cfg.public_base_url,
        bot_enabled: !cfg.discord_token.is_empty(),
        started_at: chrono::Utc::now(),
        events_tx,
        discord_http,
        connector_limits: Arc::new(Mutex::new(HashMap::new())),
    };

    let app = web::build_router(state);
    let addr = SocketAddr::from(([0, 0, 0, 0], cfg.port));
    let listener = tokio::net::TcpListener::bind(addr).await?;
    tracing::info!(%addr, "Maya Rust Dashboard listening");

    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await?;

    if let Some(mut s) = sched.take() {
        let _ = s.shutdown().await;
    }
    tracing::info!("maya-rs stopped cleanly");
    Ok(())
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };

    #[cfg(unix)]
    let terminate = async {
        if let Ok(mut sig) =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        {
            sig.recv().await;
        }
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
}
