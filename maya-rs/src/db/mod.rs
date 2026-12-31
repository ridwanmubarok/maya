pub mod connectors;
pub mod models;

use anyhow::Result;
use chrono::Utc;
use sqlx::{postgres::PgPoolOptions, PgPool};
use std::time::Duration;

use models::{
    AnalyticsBucket, CreateShopItem, GuildConfig, GuildConfigPatch, GuildSummary, MenfessLog,
    OverviewStats, ShopItem, ShopOrder, TriviaScore, UserLevel, WarnLog,
};

pub async fn connect_pool(database_url: &str) -> Result<PgPool> {
    let pool = PgPoolOptions::new()
        .max_connections(10)
        .min_connections(1)
        .acquire_timeout(Duration::from_secs(5))
        .connect(database_url)
        .await?;
    Ok(pool)
}

pub async fn list_guilds(pool: &PgPool) -> Result<Vec<GuildSummary>, sqlx::Error> {
    sqlx::query_as::<_, GuildSummary>(
        r#"
        SELECT "guildId", "levelingEnabled", "menfessEnabled",
               "dailyRiddleEnabled", "dailyPollEnabled", "storyEnabled", "pantunEnabled"
        FROM "GuildConfig"
        ORDER BY "createdAt" ASC
        "#,
    )
    .fetch_all(pool)
    .await
}

pub async fn get_or_create_guild_config(
    pool: &PgPool,
    guild_id: &str,
) -> Result<GuildConfig, sqlx::Error> {
    if let Some(cfg) = sqlx::query_as::<_, GuildConfig>(
        r#"SELECT * FROM "GuildConfig" WHERE "guildId" = $1"#,
    )
    .bind(guild_id)
    .fetch_optional(pool)
    .await?
    {
        return Ok(cfg);
    }

    let now = Utc::now().naive_utc();
    sqlx::query_as::<_, GuildConfig>(
        r#"
        INSERT INTO "GuildConfig" ("guildId", "createdAt", "updatedAt")
        VALUES ($1, $2, $2)
        ON CONFLICT ("guildId") DO UPDATE SET "updatedAt" = EXCLUDED."updatedAt"
        RETURNING *
        "#,
    )
    .bind(guild_id)
    .bind(now)
    .fetch_one(pool)
    .await
}

pub async fn update_guild_config(
    pool: &PgPool,
    guild_id: &str,
    patch: &GuildConfigPatch,
) -> Result<GuildConfig, sqlx::Error> {
    let _ = get_or_create_guild_config(pool, guild_id).await?;
    let now = Utc::now().naive_utc();

    sqlx::query_as::<_, GuildConfig>(
        r#"
        UPDATE "GuildConfig" SET
            "welcomeChannelId" = NULLIF(COALESCE($2, "welcomeChannelId"), ''),
            "moderationLogChannelId" = NULLIF(COALESCE($3, "moderationLogChannelId"), ''),
            "prefix" = COALESCE($4, "prefix"),
            "welcomeTitle" = COALESCE($5, "welcomeTitle"),
            "welcomeMessage" = COALESCE($6, "welcomeMessage"),
            "welcomeImage" = COALESCE($7, "welcomeImage"),
            "welcomeThumbnail" = COALESCE($8, "welcomeThumbnail"),
            "aiPersonality" = COALESCE($9, "aiPersonality"),
            "aiModel" = COALESCE($10, "aiModel"),
            "bannedWords" = COALESCE($11, "bannedWords"),
            "maxStrikes" = COALESCE($12, "maxStrikes"),
            "muteDuration" = COALESCE($13, "muteDuration"),
            "dailyRiddleChannelId" = NULLIF(COALESCE($14, "dailyRiddleChannelId"), ''),
            "dailyRiddleEnabled" = COALESCE($15, "dailyRiddleEnabled"),
            "dailyRiddlePostHour" = COALESCE($16, "dailyRiddlePostHour"),
            "dailyLeaderboardPostHour" = COALESCE($17, "dailyLeaderboardPostHour"),
            "dailyRiddleRewardAmount" = COALESCE($18, "dailyRiddleRewardAmount"),
            "dailyRiddleCloseRewardAmount" = COALESCE($19, "dailyRiddleCloseRewardAmount"),
            "dailyPollChannelId" = NULLIF(COALESCE($20, "dailyPollChannelId"), ''),
            "dailyPollEnabled" = COALESCE($21, "dailyPollEnabled"),
            "dailyPollPostHour" = COALESCE($22, "dailyPollPostHour"),
            "dailyPollRewardAmount" = COALESCE($23, "dailyPollRewardAmount"),
            "menfessChannelId" = NULLIF(COALESCE($24, "menfessChannelId"), ''),
            "menfessEnabled" = COALESCE($25, "menfessEnabled"),
            "voiceRewardEnabled" = COALESCE($26, "voiceRewardEnabled"),
            "voiceRewardIntervalMin" = COALESCE($27, "voiceRewardIntervalMin"),
            "voiceRewardAmount" = COALESCE($28, "voiceRewardAmount"),
            "storyChannelId" = NULLIF(COALESCE($29, "storyChannelId"), ''),
            "storyEnabled" = COALESCE($30, "storyEnabled"),
            "storyStartHour" = COALESCE($31, "storyStartHour"),
            "storyPublishHour" = COALESCE($32, "storyPublishHour"),
            "storyWordReward" = COALESCE($33, "storyWordReward"),
            "storyMvpReward" = COALESCE($34, "storyMvpReward"),
            "pantunEnabled" = COALESCE($35, "pantunEnabled"),
            "pantunChannelId" = NULLIF(COALESCE($36, "pantunChannelId"), ''),
            "pantunStartHour" = COALESCE($37, "pantunStartHour"),
            "pantunCloseHour" = COALESCE($38, "pantunCloseHour"),
            "pantunRewardAmount" = COALESCE($39, "pantunRewardAmount"),
            "pantunMvpReward" = COALESCE($40, "pantunMvpReward"),
            "monthlyResetEnabled" = COALESCE($41, "monthlyResetEnabled"),
            "monthlyResetChannelId" = NULLIF(COALESCE($42, "monthlyResetChannelId"), ''),
            "rewardChannelId" = NULLIF(COALESCE($43, "rewardChannelId"), ''),
            "historyChannelId" = NULLIF(COALESCE($44, "historyChannelId"), ''),
            "monthlyRedeemQuota" = COALESCE($45, "monthlyRedeemQuota"),
            "levelingEnabled" = COALESCE($46, "levelingEnabled"),
            "levelUpChannelId" = NULLIF(COALESCE($47, "levelUpChannelId"), ''),
            "levelUpMessage" = COALESCE($48, "levelUpMessage"),
            "updatedAt" = $49
        WHERE "guildId" = $1
        RETURNING *
        "#,
    )
    .bind(guild_id)
    .bind(&patch.welcome_channel_id)
    .bind(&patch.moderation_log_channel_id)
    .bind(&patch.prefix)
    .bind(&patch.welcome_title)
    .bind(&patch.welcome_message)
    .bind(&patch.welcome_image)
    .bind(patch.welcome_thumbnail)
    .bind(&patch.ai_personality)
    .bind(&patch.ai_model)
    .bind(&patch.banned_words)
    .bind(patch.max_strikes)
    .bind(patch.mute_duration)
    .bind(&patch.daily_riddle_channel_id)
    .bind(patch.daily_riddle_enabled)
    .bind(patch.daily_riddle_post_hour)
    .bind(patch.daily_leaderboard_post_hour)
    .bind(patch.daily_riddle_reward_amount)
    .bind(patch.daily_riddle_close_reward_amount)
    .bind(&patch.daily_poll_channel_id)
    .bind(patch.daily_poll_enabled)
    .bind(patch.daily_poll_post_hour)
    .bind(patch.daily_poll_reward_amount)
    .bind(&patch.menfess_channel_id)
    .bind(patch.menfess_enabled)
    .bind(patch.voice_reward_enabled)
    .bind(patch.voice_reward_interval_min)
    .bind(patch.voice_reward_amount)
    .bind(&patch.story_channel_id)
    .bind(patch.story_enabled)
    .bind(patch.story_start_hour)
    .bind(patch.story_publish_hour)
    .bind(patch.story_word_reward)
    .bind(patch.story_mvp_reward)
    .bind(patch.pantun_enabled)
    .bind(&patch.pantun_channel_id)
    .bind(patch.pantun_start_hour)
    .bind(patch.pantun_close_hour)
    .bind(patch.pantun_reward_amount)
    .bind(patch.pantun_mvp_reward)
    .bind(patch.monthly_reset_enabled)
    .bind(&patch.monthly_reset_channel_id)
    .bind(&patch.reward_channel_id)
    .bind(&patch.history_channel_id)
    .bind(patch.monthly_redeem_quota)
    .bind(patch.leveling_enabled)
    .bind(&patch.level_up_channel_id)
    .bind(&patch.level_up_message)
    .bind(now)
    .fetch_one(pool)
    .await
}

pub async fn get_overview_stats(
    pool: &PgPool,
    guild_id: &str,
) -> Result<OverviewStats, sqlx::Error> {
    let total_members_tracked: i64 = sqlx::query_scalar(
        r#"SELECT COUNT(*) FROM "UserLevel" WHERE "guildId" = $1"#,
    )
    .bind(guild_id)
    .fetch_one(pool)
    .await?;

    let total_warnings: i64 = sqlx::query_scalar(
        r#"SELECT COUNT(*) FROM "WarnLog" WHERE "guildId" = $1"#,
    )
    .bind(guild_id)
    .fetch_one(pool)
    .await?;

    let total_orders_pending: i64 = sqlx::query_scalar(
        r#"SELECT COUNT(*) FROM "ShopOrder" WHERE "guildId" = $1 AND status = 'PENDING'"#,
    )
    .bind(guild_id)
    .fetch_one(pool)
    .await?;

    let total_rtk_circulating: i64 = sqlx::query_scalar(
        r#"SELECT COALESCE(SUM(score), 0)::BIGINT FROM "TriviaScore" WHERE "guildId" = $1"#,
    )
    .bind(guild_id)
    .fetch_one(pool)
    .await?;

    let since = (Utc::now() - chrono::Duration::hours(24)).naive_utc();
    let total_events_24h: i64 = sqlx::query_scalar(
        r#"SELECT COUNT(*) FROM "AnalyticsLog" WHERE "guildId" = $1 AND "createdAt" >= $2"#,
    )
    .bind(guild_id)
    .bind(since)
    .fetch_one(pool)
    .await?;

    let hourly_activity = sqlx::query_as::<_, AnalyticsBucket>(
        r#"
        SELECT hour, COUNT(*)::BIGINT AS total
        FROM "AnalyticsLog"
        WHERE "guildId" = $1
        GROUP BY hour
        ORDER BY hour ASC
        "#,
    )
    .bind(guild_id)
    .fetch_all(pool)
    .await?;

    Ok(OverviewStats {
        total_members_tracked,
        total_warnings,
        total_orders_pending,
        total_rtk_circulating,
        total_events_24h,
        hourly_activity,
    })
}

pub async fn get_warnings(pool: &PgPool, guild_id: &str) -> Result<Vec<WarnLog>, sqlx::Error> {
    sqlx::query_as::<_, WarnLog>(
        r#"SELECT * FROM "WarnLog" WHERE "guildId" = $1 ORDER BY "createdAt" DESC LIMIT 100"#,
    )
    .bind(guild_id)
    .fetch_all(pool)
    .await
}

pub async fn add_warning(
    pool: &PgPool,
    guild_id: &str,
    user_id: &str,
    reason: &str,
    moderator_id: &str,
) -> Result<i64, sqlx::Error> {
    let now = Utc::now().naive_utc();
    sqlx::query(
        r#"
        INSERT INTO "WarnLog" ("userId", "guildId", reason, "moderatorId", "createdAt")
        VALUES ($1, $2, $3, $4, $5)
        "#,
    )
    .bind(user_id)
    .bind(guild_id)
    .bind(reason)
    .bind(moderator_id)
    .bind(now)
    .execute(pool)
    .await?;

    sqlx::query_scalar(
        r#"SELECT COUNT(*) FROM "WarnLog" WHERE "guildId" = $1 AND "userId" = $2"#,
    )
    .bind(guild_id)
    .bind(user_id)
    .fetch_one(pool)
    .await
}

pub async fn delete_warning(pool: &PgPool, id: i32) -> Result<bool, sqlx::Error> {
    let res = sqlx::query(r#"DELETE FROM "WarnLog" WHERE id = $1"#)
        .bind(id)
        .execute(pool)
        .await?;
    Ok(res.rows_affected() > 0)
}

pub async fn get_leaderboard(
    pool: &PgPool,
    guild_id: &str,
    limit: i64,
) -> Result<Vec<UserLevel>, sqlx::Error> {
    sqlx::query_as::<_, UserLevel>(
        r#"
        SELECT id, "guildId", "userId", username, xp, level,
               "messagesCount", "voiceSeconds", "triviaWins",
               "pantunCount", "storyCount", "pollCount", "lastMessageXpAt"
        FROM "UserLevel"
        WHERE "guildId" = $1
        ORDER BY xp DESC
        LIMIT $2
        "#,
    )
    .bind(guild_id)
    .bind(limit)
    .fetch_all(pool)
    .await
}

pub async fn get_economy_scores(
    pool: &PgPool,
    guild_id: &str,
    limit: i64,
) -> Result<Vec<TriviaScore>, sqlx::Error> {
    sqlx::query_as::<_, TriviaScore>(
        r#"
        SELECT id, "guildId", "userId", username, score, "dailyScore", "dailyQuizScore",
               "participatedVoice", "participatedTrivia", "participatedPoll",
               "participatedStory", "participatedPantun"
        FROM "TriviaScore"
        WHERE "guildId" = $1
        ORDER BY score DESC
        LIMIT $2
        "#,
    )
    .bind(guild_id)
    .bind(limit)
    .fetch_all(pool)
    .await
}

pub async fn get_shop_items(pool: &PgPool, guild_id: &str) -> Result<Vec<ShopItem>, sqlx::Error> {
    sqlx::query_as::<_, ShopItem>(
        r#"SELECT * FROM "ShopItem" WHERE "guildId" = $1 ORDER BY "createdAt" DESC"#,
    )
    .bind(guild_id)
    .fetch_all(pool)
    .await
}

pub async fn create_shop_item(
    pool: &PgPool,
    guild_id: &str,
    item: &CreateShopItem,
) -> Result<ShopItem, sqlx::Error> {
    let now = Utc::now().naive_utc();
    sqlx::query_as::<_, ShopItem>(
        r#"
        INSERT INTO "ShopItem" ("guildId", title, description, "priceRtk", category, "imageUrl", active, "createdAt")
        VALUES ($1, $2, $3, $4, $5, $6, true, $7)
        RETURNING *
        "#,
    )
    .bind(guild_id)
    .bind(&item.title)
    .bind(&item.description)
    .bind(item.price_rtk)
    .bind(&item.category)
    .bind(&item.image_url)
    .bind(now)
    .fetch_one(pool)
    .await
}

pub async fn delete_shop_item(pool: &PgPool, id: i32) -> Result<bool, sqlx::Error> {
    let res = sqlx::query(r#"DELETE FROM "ShopItem" WHERE id = $1"#)
        .bind(id)
        .execute(pool)
        .await?;
    Ok(res.rows_affected() > 0)
}

pub async fn get_shop_orders(pool: &PgPool, guild_id: &str) -> Result<Vec<ShopOrder>, sqlx::Error> {
    sqlx::query_as::<_, ShopOrder>(
        r#"SELECT * FROM "ShopOrder" WHERE "guildId" = $1 ORDER BY "createdAt" DESC LIMIT 100"#,
    )
    .bind(guild_id)
    .fetch_all(pool)
    .await
}

pub async fn update_order_status(
    pool: &PgPool,
    order_id: &str,
    status: &str,
) -> Result<bool, sqlx::Error> {
    let res = sqlx::query(r#"UPDATE "ShopOrder" SET status = $2 WHERE "orderId" = $1"#)
        .bind(order_id)
        .bind(status)
        .execute(pool)
        .await?;
    Ok(res.rows_affected() > 0)
}

pub async fn get_menfess_logs(pool: &PgPool, guild_id: &str) -> Result<Vec<MenfessLog>, sqlx::Error> {
    sqlx::query_as::<_, MenfessLog>(
        r#"
        SELECT id, code, "guildId", "targetName", content, "aiFilterPass", "createdAt"
        FROM "MenfessLog"
        WHERE "guildId" = $1
        ORDER BY "createdAt" DESC
        LIMIT 50
        "#,
    )
    .bind(guild_id)
    .fetch_all(pool)
    .await
}

pub async fn record_analytics(
    pool: &PgPool,
    guild_id: &str,
    event_type: &str,
    event_name: Option<&str>,
) {
    let now = Utc::now();
    let hour = now.format("%H").to_string().parse::<i32>().unwrap_or(0);
    let _ = sqlx::query(
        r#"
        INSERT INTO "AnalyticsLog" ("guildId", "eventType", "eventName", hour, "createdAt")
        VALUES ($1, $2, $3, $4, $5)
        "#,
    )
    .bind(guild_id)
    .bind(event_type)
    .bind(event_name)
    .bind(hour)
    .bind(now.naive_utc())
    .execute(pool)
    .await;
}

pub async fn award_message_xp(
    pool: &PgPool,
    guild_id: &str,
    user_id: &str,
    username: &str,
    xp_gain: i32,
) -> Result<Option<i32>, sqlx::Error> {
    let now = Utc::now().naive_utc();
    let row = sqlx::query_as::<_, UserLevel>(
        r#"
        INSERT INTO "UserLevel" ("guildId", "userId", username, xp, level, "messagesCount", "lastMessageXpAt", "createdAt", "updatedAt")
        VALUES ($1, $2, $3, $4, 0, 1, $5, $5, $5)
        ON CONFLICT ("guildId", "userId") DO UPDATE SET
            username = EXCLUDED.username,
            xp = CASE
                WHEN "UserLevel"."lastMessageXpAt" IS NULL
                  OR EXTRACT(EPOCH FROM ($5 - "UserLevel"."lastMessageXpAt")) >= 60
                THEN "UserLevel".xp + $4
                ELSE "UserLevel".xp
            END,
            "messagesCount" = "UserLevel"."messagesCount" + 1,
            "lastMessageXpAt" = CASE
                WHEN "UserLevel"."lastMessageXpAt" IS NULL
                  OR EXTRACT(EPOCH FROM ($5 - "UserLevel"."lastMessageXpAt")) >= 60
                THEN $5
                ELSE "UserLevel"."lastMessageXpAt"
            END,
            "updatedAt" = $5
        RETURNING id, "guildId", "userId", username, xp, level,
                  "messagesCount", "voiceSeconds", "triviaWins",
                  "pantunCount", "storyCount", "pollCount", "lastMessageXpAt"
        "#,
    )
    .bind(guild_id)
    .bind(user_id)
    .bind(username)
    .bind(xp_gain)
    .bind(now)
    .fetch_one(pool)
    .await?;

    let new_level = ((row.xp as f64 / 100.0).sqrt()).floor() as i32;
    if new_level > row.level {
        sqlx::query(r#"UPDATE "UserLevel" SET level = $2, "updatedAt" = $3 WHERE id = $1"#)
            .bind(row.id)
            .bind(new_level)
            .bind(now)
            .execute(pool)
            .await?;
        return Ok(Some(new_level));
    }
    Ok(None)
}

pub async fn get_mabar_sessions(
    pool: &PgPool,
    guild_id: &str,
) -> Result<Vec<models::GameSession>, sqlx::Error> {
    sqlx::query_as::<_, models::GameSession>(
        r#"
        SELECT id, "guildId", "channelId", game, description, "playTime",
               "gameUrl", "maxPlayers", "creatorName", status, "createdAt"
        FROM "GameSession"
        WHERE "guildId" = $1
        ORDER BY "createdAt" DESC
        LIMIT 50
        "#,
    )
    .bind(guild_id)
    .fetch_all(pool)
    .await
}

pub async fn update_mabar_status(
    pool: &PgPool,
    guild_id: &str,
    id: &str,
    status: &str,
) -> Result<bool, sqlx::Error> {
    let res = sqlx::query(
        r#"UPDATE "GameSession" SET status = $3 WHERE id = $1 AND "guildId" = $2"#,
    )
    .bind(id)
    .bind(guild_id)
    .bind(status)
    .execute(pool)
    .await?;
    Ok(res.rows_affected() > 0)
}

pub async fn get_reaction_role_menus(
    pool: &PgPool,
    guild_id: &str,
) -> Result<Vec<models::ReactionRoleMenu>, sqlx::Error> {
    sqlx::query_as::<_, models::ReactionRoleMenu>(
        r#"
        SELECT id, "guildId", "channelId", "messageId", title, description, color, "createdAt"
        FROM "ReactionRoleMenu"
        WHERE "guildId" = $1
        ORDER BY "createdAt" DESC
        LIMIT 50
        "#,
    )
    .bind(guild_id)
    .fetch_all(pool)
    .await
}

pub async fn delete_reaction_role_menu(
    pool: &PgPool,
    guild_id: &str,
    id: &str,
) -> Result<bool, sqlx::Error> {
    let res = sqlx::query(
        r#"DELETE FROM "ReactionRoleMenu" WHERE id = $1 AND "guildId" = $2"#,
    )
    .bind(id)
    .bind(guild_id)
    .execute(pool)
    .await?;
    Ok(res.rows_affected() > 0)
}

pub async fn get_ai_history(
    pool: &PgPool,
    guild_id: &str,
    limit: i64,
) -> Result<Vec<models::AiChatMessage>, sqlx::Error> {
    sqlx::query_as::<_, models::AiChatMessage>(
        r#"
        SELECT id, "guildId", "userId", username, role, content, "createdAt"
        FROM "AiChatMessage"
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

pub async fn clear_ai_history(pool: &PgPool, guild_id: &str) -> Result<u64, sqlx::Error> {
    let res = sqlx::query(r#"DELETE FROM "AiChatMessage" WHERE "guildId" = $1"#)
        .bind(guild_id)
        .execute(pool)
        .await?;
    Ok(res.rows_affected())
}

pub async fn adjust_economy_score(
    pool: &PgPool,
    guild_id: &str,
    user_id: &str,
    username: &str,
    delta: i32,
) -> Result<TriviaScore, sqlx::Error> {
    let now = Utc::now().naive_utc();
    sqlx::query_as::<_, TriviaScore>(
        r#"
        INSERT INTO "TriviaScore" ("guildId", "userId", username, score, "createdAt", "updatedAt")
        VALUES ($1, $2, $3, GREATEST(0, $4), $5, $5)
        ON CONFLICT ("guildId", "userId") DO UPDATE SET
            username = CASE WHEN $3 <> '' THEN $3 ELSE "TriviaScore".username END,
            score = GREATEST(0, "TriviaScore".score + $4),
            "updatedAt" = $5
        RETURNING id, "guildId", "userId", username, score, "dailyScore", "dailyQuizScore",
                  "participatedVoice", "participatedTrivia", "participatedPoll",
                  "participatedStory", "participatedPantun"
        "#,
    )
    .bind(guild_id)
    .bind(user_id)
    .bind(username)
    .bind(delta)
    .bind(now)
    .fetch_one(pool)
    .await
}
