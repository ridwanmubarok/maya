use anyhow::Result;
use chrono::Utc;
use sqlx::PgPool;
use tokio_cron_scheduler::{Job, JobScheduler};

/// Starts lightweight background schedulers using 6-field seconds-first cron syntax.
pub async fn start_scheduler(pool: PgPool) -> Result<JobScheduler> {
    let sched = JobScheduler::new().await?;

    // Every hour on the hour: heartbeat check for enabled daily features
    let pool_hourly = pool.clone();
    sched
        .add(Job::new_async("0 0 * * * *", move |_uuid, _lock| {
            let pool = pool_hourly.clone();
            Box::pin(async move {
                let hour = Utc::now().format("%H").to_string().parse::<i32>().unwrap_or(0);
                // Convert UTC -> WIB (UTC+7)
                let wib_hour = (hour + 7) % 24;
                if let Ok(guilds) = crate::db::list_guilds(&pool).await {
                    tracing::debug!(
                        wib_hour,
                        guild_count = guilds.len(),
                        "Hourly scheduler tick"
                    );
                }
            })
        })?)
        .await?;

    sched.start().await?;
    Ok(sched)
}
