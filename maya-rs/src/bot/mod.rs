use chrono::{Duration, Utc};
use serenity::{
    all::{
        ChannelId, Context, CreateEmbed, CreateMessage, EventHandler, GatewayIntents, Member,
        Message, Ready,
    },
    async_trait, Client,
};
use sqlx::PgPool;
use tokio::sync::broadcast;

use crate::db;

#[derive(Clone, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveEvent {
    pub event_type: String,
    pub username: String,
    pub action: String,
    pub guild_id: String,
    pub timestamp: String,
}

pub struct Handler {
    pub pool: PgPool,
    pub events_tx: broadcast::Sender<LiveEvent>,
}

#[async_trait]
impl EventHandler for Handler {
    async fn ready(&self, _ctx: Context, ready: Ready) {
        tracing::info!(
            bot = %ready.user.name,
            guilds = ready.guilds.len(),
            "Maya Rust Discord gateway online"
        );
    }

    async fn guild_member_addition(&self, ctx: Context, new_member: Member) {
        let guild_id = new_member.guild_id.to_string();
        let Ok(cfg) = db::get_or_create_guild_config(&self.pool, &guild_id).await else {
            return;
        };

        let Some(ch_id) = cfg.welcome_channel_id.and_then(|s| s.parse::<u64>().ok()) else {
            return;
        };

        let desc = cfg
            .welcome_message
            .replace("{username}", &new_member.user.name)
            .replace("{guildName}", &guild_id)
            .replace("{memberCount}", "•");

        let mut embed = CreateEmbed::new()
            .title(cfg.welcome_title)
            .description(desc)
            .color(0x5865F2);

        if !cfg.welcome_image.is_empty() {
            embed = embed.image(cfg.welcome_image);
        }
        if cfg.welcome_thumbnail {
            if let Some(avatar) = new_member.user.avatar_url() {
                embed = embed.thumbnail(avatar);
            }
        }

        let _ = ChannelId::new(ch_id)
            .send_message(&ctx.http, CreateMessage::new().embed(embed))
            .await;

        db::record_analytics(&self.pool, &guild_id, "member_join", Some(&new_member.user.name))
            .await;
    }

    async fn message(&self, ctx: Context, msg: Message) {
        if msg.author.bot {
            return;
        }
        let Some(guild_id_obj) = msg.guild_id else {
            return;
        };
        let guild_id = guild_id_obj.to_string();

        let Ok(cfg) = db::get_or_create_guild_config(&self.pool, &guild_id).await else {
            return;
        };

        // Automod: bad-word check
        let content_lower = msg.content.to_lowercase();
        let banned: Vec<String> = cfg
            .banned_words
            .split(',')
            .map(|w| w.trim().to_lowercase())
            .filter(|w| !w.is_empty())
            .collect();

        if banned.iter().any(|w| content_lower.contains(w)) {
            let _ = msg.delete(&ctx.http).await;
            let user_id = msg.author.id.to_string();
            let strikes = db::add_warning(
                &self.pool,
                &guild_id,
                &user_id,
                "Automod: kata terlarang terdeteksi",
                "MAYA_AUTOMOD",
            )
            .await
            .unwrap_or(1);

            let _ = msg
                .channel_id
                .say(
                    &ctx.http,
                    format!(
                        "<@{}> pesan dihapus oleh Automod (strike **{}/{}**).",
                        msg.author.id, strikes, cfg.max_strikes
                    ),
                )
                .await;

            if strikes >= cfg.max_strikes as i64 {
                if let Ok(mut member) = guild_id_obj.member(&ctx.http, msg.author.id).await {
                    let until = Utc::now() + Duration::minutes(cfg.mute_duration.max(1) as i64);
                    let _ = member
                        .disable_communication_until_datetime(&ctx.http, serenity::all::Timestamp::from(until))
                        .await;
                }
            }

            let _ = self.events_tx.send(LiveEvent {
                event_type: "automod".to_string(),
                username: msg.author.name.clone(),
                action: format!("Strike {}/{}", strikes, cfg.max_strikes),
                guild_id: guild_id.clone(),
                timestamp: Utc::now().to_rfc3339(),
            });
            return;
        }

        // Prefix health check
        if msg.content.trim() == format!("{}ping", cfg.prefix) {
            let _ = msg
                .channel_id
                .say(&ctx.http, "Pong! Maya Rust engine aktif & ringan.")
                .await;
            return;
        }

        // Leveling XP with 60s cooldown handled atomically in PostgreSQL
        if cfg.leveling_enabled {
            if let Ok(Some(new_level)) = db::award_message_xp(
                &self.pool,
                &guild_id,
                &msg.author.id.to_string(),
                &msg.author.name,
                15,
            )
            .await
            {
                let text = cfg
                    .level_up_message
                    .replace("{user}", &format!("<@{}>", msg.author.id))
                    .replace("{level}", &new_level.to_string());

                let target_ch = cfg
                    .level_up_channel_id
                    .and_then(|s| s.parse::<u64>().ok())
                    .map(ChannelId::new)
                    .unwrap_or(msg.channel_id);
                let _ = target_ch.say(&ctx.http, text).await;

                let _ = self.events_tx.send(LiveEvent {
                    event_type: "levelup".to_string(),
                    username: msg.author.name.clone(),
                    action: format!("Naik ke Level {}", new_level),
                    guild_id: guild_id.clone(),
                    timestamp: Utc::now().to_rfc3339(),
                });
            }
        }

        db::record_analytics(&self.pool, &guild_id, "message", None).await;
    }
}

pub async fn build_client(
    token: &str,
    pool: PgPool,
    events_tx: broadcast::Sender<LiveEvent>,
) -> anyhow::Result<Client> {
    let intents = GatewayIntents::GUILDS
        | GatewayIntents::GUILD_MEMBERS
        | GatewayIntents::GUILD_MESSAGES
        | GatewayIntents::MESSAGE_CONTENT
        | GatewayIntents::GUILD_MODERATION;

    let client = Client::builder(token, intents)
        .event_handler(Handler { pool, events_tx })
        .await?;
    Ok(client)
}
