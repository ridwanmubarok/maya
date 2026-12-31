use std::env;

#[derive(Clone, Debug)]
pub struct Config {
    pub discord_token: String,
    pub client_id: Option<String>,
    pub disable_discord_bot: bool,
    pub database_url: String,
    pub port: u16,
    pub public_base_url: Option<String>,
    pub dashboard_password: String,
    pub gemini_api_key: Option<String>,
    pub gemini_model: String,
    pub groq_api_key: Option<String>,
    pub nvidia_api_key: Option<String>,
    pub s3_public_base_url: Option<String>,
}

/// Strips Prisma-only `?schema=...` query param from PostgreSQL URLs so `sqlx`
/// connects cleanly using an unmodified Prisma `.env`.
pub fn sanitize_pg_url(raw: &str) -> String {
    let Some((base, query)) = raw.split_once('?') else {
        return raw.to_string();
    };
    let kept: Vec<&str> = query
        .split('&')
        .filter(|pair| {
            let key = pair.split('=').next().unwrap_or("").trim();
            !key.is_empty() && !key.eq_ignore_ascii_case("schema")
        })
        .collect();
    if kept.is_empty() {
        base.to_string()
    } else {
        format!("{base}?{}", kept.join("&"))
    }
}

impl Config {
    pub fn from_env() -> Self {
        let _ = dotenvy::dotenv();

        let disable_discord_bot = matches!(
            env::var("DISABLE_DISCORD_BOT")
                .or_else(|_| env::var("WEB_ONLY"))
                .unwrap_or_default()
                .to_lowercase()
                .as_str(),
            "true" | "1" | "yes"
        );

        let discord_token = env::var("DISCORD_TOKEN").unwrap_or_default();
        let client_id = env::var("CLIENT_ID").ok().filter(|s| !s.is_empty());

        let raw_db_url = env::var("DATABASE_URL")
            .unwrap_or_else(|_| "postgresql://postgres:password@localhost:5432/maya".to_string());
        let database_url = sanitize_pg_url(&raw_db_url);

        let port = env::var("PORT")
            .ok()
            .and_then(|v| v.parse::<u16>().ok())
            .unwrap_or(3000);

        // Support existing server `.env` key `PUBLIC_URL` as well as `PUBLIC_BASE_URL`
        let public_base_url = env::var("PUBLIC_URL")
            .or_else(|_| env::var("PUBLIC_BASE_URL"))
            .ok()
            .map(|s| s.trim_end_matches('/').to_string())
            .filter(|s| !s.is_empty());

        let dashboard_password =
            env::var("DASHBOARD_PASSWORD").unwrap_or_else(|_| "admin123".to_string());
        let gemini_api_key = env::var("GEMINI_API_KEY").ok().filter(|s| !s.is_empty());
        let gemini_model = env::var("GEMINI_MODEL")
            .ok()
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "gemini-3.6-flash".to_string());
        let groq_api_key = env::var("GROQ_API_KEY").ok().filter(|s| !s.is_empty());
        let nvidia_api_key = env::var("NVIDIA_API_KEY").ok().filter(|s| !s.is_empty());
        let s3_public_base_url = env::var("S3_PUBLIC_BASE_URL")
            .ok()
            .map(|s| s.trim_end_matches('/').to_string())
            .filter(|s| !s.is_empty());

        Self {
            discord_token,
            client_id,
            disable_discord_bot,
            database_url,
            port,
            public_base_url,
            dashboard_password,
            gemini_api_key,
            gemini_model,
            groq_api_key,
            nvidia_api_key,
            s3_public_base_url,
        }
    }
}
