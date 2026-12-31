use chrono::NaiveDateTime;
use serde::{Deserialize, Serialize};
use sqlx::FromRow;

/// Matches Prisma model `GuildConfig` exactly.
/// Prisma `DateTime` without `@db.Timestamptz` maps to PostgreSQL `TIMESTAMP(3)`
/// which MUST decode to `chrono::NaiveDateTime` in sqlx.
#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct GuildConfig {
    #[sqlx(rename = "guildId")]
    pub guild_id: String,
    #[sqlx(rename = "welcomeChannelId")]
    pub welcome_channel_id: Option<String>,
    #[sqlx(rename = "moderationLogChannelId")]
    pub moderation_log_channel_id: Option<String>,
    pub prefix: String,
    #[sqlx(rename = "welcomeTitle")]
    pub welcome_title: String,
    #[sqlx(rename = "welcomeMessage")]
    pub welcome_message: String,
    #[sqlx(rename = "welcomeImage")]
    pub welcome_image: String,
    #[sqlx(rename = "welcomeThumbnail")]
    pub welcome_thumbnail: bool,
    #[sqlx(rename = "aiPersonality")]
    pub ai_personality: String,
    #[sqlx(rename = "aiModel")]
    pub ai_model: Option<String>,
    #[sqlx(rename = "bannedWords")]
    pub banned_words: String,
    #[sqlx(rename = "maxStrikes")]
    pub max_strikes: i32,
    #[sqlx(rename = "muteDuration")]
    pub mute_duration: i32,
    #[sqlx(rename = "dailyRiddleChannelId")]
    pub daily_riddle_channel_id: Option<String>,
    #[sqlx(rename = "dailyRiddleEnabled")]
    pub daily_riddle_enabled: bool,
    #[sqlx(rename = "dailyRiddlePostHour")]
    pub daily_riddle_post_hour: i32,
    #[sqlx(rename = "dailyLeaderboardPostHour")]
    pub daily_leaderboard_post_hour: i32,
    #[sqlx(rename = "dailyRiddleRewardAmount")]
    pub daily_riddle_reward_amount: i32,
    #[sqlx(rename = "dailyRiddleCloseRewardAmount")]
    pub daily_riddle_close_reward_amount: i32,
    #[sqlx(rename = "dailyPollChannelId")]
    pub daily_poll_channel_id: Option<String>,
    #[sqlx(rename = "dailyPollEnabled")]
    pub daily_poll_enabled: bool,
    #[sqlx(rename = "dailyPollPostHour")]
    pub daily_poll_post_hour: i32,
    #[sqlx(rename = "dailyPollRewardAmount")]
    pub daily_poll_reward_amount: i32,
    #[sqlx(rename = "menfessChannelId")]
    pub menfess_channel_id: Option<String>,
    #[sqlx(rename = "menfessEnabled")]
    pub menfess_enabled: bool,
    #[sqlx(rename = "voiceRewardEnabled")]
    pub voice_reward_enabled: bool,
    #[sqlx(rename = "voiceRewardIntervalMin")]
    pub voice_reward_interval_min: i32,
    #[sqlx(rename = "voiceRewardAmount")]
    pub voice_reward_amount: i32,
    #[sqlx(rename = "storyChannelId")]
    pub story_channel_id: Option<String>,
    #[sqlx(rename = "storyEnabled")]
    pub story_enabled: bool,
    #[sqlx(rename = "storyStartHour")]
    pub story_start_hour: i32,
    #[sqlx(rename = "storyPublishHour")]
    pub story_publish_hour: i32,
    #[sqlx(rename = "storyWordReward")]
    pub story_word_reward: i32,
    #[sqlx(rename = "storyMvpReward")]
    pub story_mvp_reward: i32,
    #[sqlx(rename = "pantunEnabled")]
    pub pantun_enabled: bool,
    #[sqlx(rename = "pantunChannelId")]
    pub pantun_channel_id: Option<String>,
    #[sqlx(rename = "pantunStartHour")]
    pub pantun_start_hour: i32,
    #[sqlx(rename = "pantunCloseHour")]
    pub pantun_close_hour: i32,
    #[sqlx(rename = "pantunRewardAmount")]
    pub pantun_reward_amount: i32,
    #[sqlx(rename = "pantunMvpReward")]
    pub pantun_mvp_reward: i32,
    #[sqlx(rename = "monthlyResetEnabled")]
    pub monthly_reset_enabled: bool,
    #[sqlx(rename = "monthlyResetChannelId")]
    pub monthly_reset_channel_id: Option<String>,
    #[sqlx(rename = "rewardChannelId")]
    pub reward_channel_id: Option<String>,
    #[sqlx(rename = "historyChannelId")]
    pub history_channel_id: Option<String>,
    #[sqlx(rename = "monthlyRedeemQuota")]
    pub monthly_redeem_quota: i32,
    #[sqlx(rename = "levelingEnabled")]
    pub leveling_enabled: bool,
    #[sqlx(rename = "levelUpChannelId")]
    pub level_up_channel_id: Option<String>,
    #[sqlx(rename = "levelUpMessage")]
    pub level_up_message: String,
    #[sqlx(rename = "createdAt")]
    pub created_at: NaiveDateTime,
    #[sqlx(rename = "updatedAt")]
    pub updated_at: NaiveDateTime,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GuildConfigPatch {
    pub welcome_channel_id: Option<String>,
    pub moderation_log_channel_id: Option<String>,
    pub prefix: Option<String>,
    pub welcome_title: Option<String>,
    pub welcome_message: Option<String>,
    pub welcome_image: Option<String>,
    pub welcome_thumbnail: Option<bool>,
    pub ai_personality: Option<String>,
    pub ai_model: Option<String>,
    pub banned_words: Option<String>,
    pub max_strikes: Option<i32>,
    pub mute_duration: Option<i32>,
    pub daily_riddle_channel_id: Option<String>,
    pub daily_riddle_enabled: Option<bool>,
    pub daily_riddle_post_hour: Option<i32>,
    pub daily_leaderboard_post_hour: Option<i32>,
    pub daily_riddle_reward_amount: Option<i32>,
    pub daily_riddle_close_reward_amount: Option<i32>,
    pub daily_poll_channel_id: Option<String>,
    pub daily_poll_enabled: Option<bool>,
    pub daily_poll_post_hour: Option<i32>,
    pub daily_poll_reward_amount: Option<i32>,
    pub menfess_channel_id: Option<String>,
    pub menfess_enabled: Option<bool>,
    pub voice_reward_enabled: Option<bool>,
    pub voice_reward_interval_min: Option<i32>,
    pub voice_reward_amount: Option<i32>,
    pub story_channel_id: Option<String>,
    pub story_enabled: Option<bool>,
    pub story_start_hour: Option<i32>,
    pub story_publish_hour: Option<i32>,
    pub story_word_reward: Option<i32>,
    pub story_mvp_reward: Option<i32>,
    pub pantun_enabled: Option<bool>,
    pub pantun_channel_id: Option<String>,
    pub pantun_start_hour: Option<i32>,
    pub pantun_close_hour: Option<i32>,
    pub pantun_reward_amount: Option<i32>,
    pub pantun_mvp_reward: Option<i32>,
    pub monthly_reset_enabled: Option<bool>,
    pub monthly_reset_channel_id: Option<String>,
    pub reward_channel_id: Option<String>,
    pub history_channel_id: Option<String>,
    pub monthly_redeem_quota: Option<i32>,
    pub leveling_enabled: Option<bool>,
    pub level_up_channel_id: Option<String>,
    pub level_up_message: Option<String>,
}

#[derive(Debug, Clone, Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct WarnLog {
    pub id: i32,
    #[sqlx(rename = "userId")]
    pub user_id: String,
    #[sqlx(rename = "guildId")]
    pub guild_id: String,
    pub reason: String,
    #[sqlx(rename = "moderatorId")]
    pub moderator_id: String,
    #[sqlx(rename = "createdAt")]
    pub created_at: NaiveDateTime,
}

#[derive(Debug, Clone, Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct UserLevel {
    pub id: i32,
    #[sqlx(rename = "guildId")]
    pub guild_id: String,
    #[sqlx(rename = "userId")]
    pub user_id: String,
    pub username: String,
    pub xp: i32,
    pub level: i32,
    #[sqlx(rename = "messagesCount")]
    pub messages_count: i32,
    #[sqlx(rename = "voiceSeconds")]
    pub voice_seconds: i32,
    #[sqlx(rename = "triviaWins")]
    pub trivia_wins: i32,
    #[sqlx(rename = "pantunCount")]
    pub pantun_count: i32,
    #[sqlx(rename = "storyCount")]
    pub story_count: i32,
    #[sqlx(rename = "pollCount")]
    pub poll_count: i32,
    #[sqlx(rename = "lastMessageXpAt")]
    pub last_message_xp_at: Option<NaiveDateTime>,
}

#[derive(Debug, Clone, Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct TriviaScore {
    pub id: i32,
    #[sqlx(rename = "guildId")]
    pub guild_id: String,
    #[sqlx(rename = "userId")]
    pub user_id: String,
    pub username: String,
    pub score: i32,
    #[sqlx(rename = "dailyScore")]
    pub daily_score: i32,
    #[sqlx(rename = "dailyQuizScore")]
    pub daily_quiz_score: i32,
    #[sqlx(rename = "participatedVoice")]
    pub participated_voice: bool,
    #[sqlx(rename = "participatedTrivia")]
    pub participated_trivia: bool,
    #[sqlx(rename = "participatedPoll")]
    pub participated_poll: bool,
    #[sqlx(rename = "participatedStory")]
    pub participated_story: bool,
    #[sqlx(rename = "participatedPantun")]
    pub participated_pantun: bool,
}

#[derive(Debug, Clone, Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct ShopItem {
    pub id: i32,
    #[sqlx(rename = "guildId")]
    pub guild_id: String,
    pub title: String,
    pub description: String,
    #[sqlx(rename = "priceRtk")]
    pub price_rtk: i32,
    pub category: String,
    #[sqlx(rename = "imageUrl")]
    pub image_url: Option<String>,
    pub active: bool,
    #[sqlx(rename = "createdAt")]
    pub created_at: NaiveDateTime,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateShopItem {
    pub title: String,
    pub description: String,
    pub price_rtk: i32,
    #[serde(default = "default_category")]
    pub category: String,
    pub image_url: Option<String>,
}

fn default_category() -> String {
    "GAME".to_string()
}

#[derive(Debug, Clone, Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct ShopOrder {
    pub id: i32,
    #[sqlx(rename = "orderId")]
    pub order_id: String,
    #[sqlx(rename = "guildId")]
    pub guild_id: String,
    #[sqlx(rename = "userId")]
    pub user_id: String,
    pub username: String,
    #[sqlx(rename = "itemTitle")]
    pub item_title: String,
    #[sqlx(rename = "priceRtk")]
    pub price_rtk: i32,
    #[sqlx(rename = "targetInput")]
    pub target_input: String,
    pub status: String,
    pub notes: Option<String>,
    #[sqlx(rename = "createdAt")]
    pub created_at: NaiveDateTime,
}

#[derive(Debug, Clone, Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct MenfessLog {
    pub id: i32,
    pub code: String,
    #[sqlx(rename = "guildId")]
    pub guild_id: String,
    #[sqlx(rename = "targetName")]
    pub target_name: Option<String>,
    pub content: String,
    #[sqlx(rename = "aiFilterPass")]
    pub ai_filter_pass: bool,
    #[sqlx(rename = "createdAt")]
    pub created_at: NaiveDateTime,
}

#[derive(Debug, Clone, Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct AnalyticsBucket {
    pub hour: i32,
    pub total: i64,
}

#[derive(Debug, Clone, Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct GuildSummary {
    #[sqlx(rename = "guildId")]
    pub guild_id: String,
    #[sqlx(rename = "levelingEnabled")]
    pub leveling_enabled: bool,
    #[sqlx(rename = "menfessEnabled")]
    pub menfess_enabled: bool,
    #[sqlx(rename = "dailyRiddleEnabled")]
    pub daily_riddle_enabled: bool,
    #[sqlx(rename = "dailyPollEnabled")]
    pub daily_poll_enabled: bool,
    #[sqlx(rename = "storyEnabled")]
    pub story_enabled: bool,
    #[sqlx(rename = "pantunEnabled")]
    pub pantun_enabled: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OverviewStats {
    pub total_members_tracked: i64,
    pub total_warnings: i64,
    pub total_orders_pending: i64,
    pub total_rtk_circulating: i64,
    pub total_events_24h: i64,
    pub hourly_activity: Vec<AnalyticsBucket>,
}

#[derive(Debug, Clone, Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct GameSession {
    pub id: String,
    #[sqlx(rename = "guildId")]
    pub guild_id: String,
    #[sqlx(rename = "channelId")]
    pub channel_id: String,
    pub game: String,
    pub description: String,
    #[sqlx(rename = "playTime")]
    pub play_time: String,
    #[sqlx(rename = "gameUrl")]
    pub game_url: Option<String>,
    #[sqlx(rename = "maxPlayers")]
    pub max_players: i32,
    #[sqlx(rename = "creatorName")]
    pub creator_name: String,
    pub status: String,
    #[sqlx(rename = "createdAt")]
    pub created_at: NaiveDateTime,
}

#[derive(Debug, Clone, Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct ReactionRoleMenu {
    pub id: String,
    #[sqlx(rename = "guildId")]
    pub guild_id: String,
    #[sqlx(rename = "channelId")]
    pub channel_id: String,
    #[sqlx(rename = "messageId")]
    pub message_id: String,
    pub title: String,
    pub description: String,
    pub color: String,
    #[sqlx(rename = "createdAt")]
    pub created_at: NaiveDateTime,
}

#[derive(Debug, Clone, Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct AiChatMessage {
    pub id: i32,
    #[sqlx(rename = "guildId")]
    pub guild_id: String,
    #[sqlx(rename = "userId")]
    pub user_id: String,
    pub username: String,
    pub role: String,
    pub content: String,
    #[sqlx(rename = "createdAt")]
    pub created_at: NaiveDateTime,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdjustEconomyBody {
    pub user_id: String,
    pub username: String,
    pub delta: i32,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SendEmbedBody {
    pub channel_id: String,
    pub title: String,
    pub description: String,
    pub color: Option<String>,
    pub image_url: Option<String>,
    pub footer: Option<String>,
}
