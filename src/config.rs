use std::{env, sync::Arc};
use thiserror::Error;

#[derive(Clone)]
pub struct Config {
    pub database_url: String,
    pub auth_jwt_secret: Arc<[u8]>,
    pub jwt_issuer: String,
    pub integration_encryption_key: std::sync::Arc<[u8]>,
    pub cron_secret: Arc<[u8]>,
    pub cors_origins: Vec<String>,
}

#[derive(Debug, Error)]
pub enum ConfigError {
    #[error("required environment variable {0} is missing")]
    Missing(&'static str),
    #[error("{0} must contain at least 32 characters")]
    WeakSecret(&'static str),
    #[error("CORS origin must be an exact http(s) origin without path, query, or wildcard")]
    InvalidCorsOrigin,
}

impl Config {
    pub fn from_env() -> Result<Self, ConfigError> {
        let database_url =
            env::var("DATABASE_URL").map_err(|_| ConfigError::Missing("DATABASE_URL"))?;
        let auth =
            env::var("AUTH_JWT_SECRET").map_err(|_| ConfigError::Missing("AUTH_JWT_SECRET"))?;
        let cron = env::var("CRON_SECRET").map_err(|_| ConfigError::Missing("CRON_SECRET"))?;
        let encryption = env::var("INTEGRATION_ENCRYPTION_KEY")
            .map_err(|_| ConfigError::Missing("INTEGRATION_ENCRYPTION_KEY"))?;
        if auth.len() < 32 {
            return Err(ConfigError::WeakSecret("AUTH_JWT_SECRET"));
        }
        if cron.len() < 32 {
            return Err(ConfigError::WeakSecret("CRON_SECRET"));
        }
        let encryption_key =
            base64::Engine::decode(&base64::engine::general_purpose::STANDARD, encryption)
                .map_err(|_| ConfigError::WeakSecret("INTEGRATION_ENCRYPTION_KEY"))?;
        if encryption_key.len() != 32 {
            return Err(ConfigError::WeakSecret("INTEGRATION_ENCRYPTION_KEY"));
        }
        let cors_origins: Vec<String> = env::var("CORS_ALLOWED_ORIGINS")
            .unwrap_or_default()
            .split(',')
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned)
            .collect();
        let mut normalized_origins = Vec::with_capacity(cors_origins.len());
        for origin in cors_origins.iter().map(String::as_str) {
            let parsed = url::Url::parse(origin).map_err(|_| ConfigError::InvalidCorsOrigin)?;
            if !matches!(parsed.scheme(), "http" | "https")
                || parsed.host_str().is_none()
                || parsed.path() != "/"
                || parsed.query().is_some()
                || parsed.fragment().is_some()
                || !parsed.username().is_empty()
                || parsed.password().is_some()
                || origin == "*"
            {
                return Err(ConfigError::InvalidCorsOrigin);
            }
            normalized_origins.push(parsed.origin().ascii_serialization());
        }
        Ok(Self {
            database_url,
            auth_jwt_secret: Arc::from(auth.into_bytes()),
            jwt_issuer: env::var("JWT_ISSUER").unwrap_or_else(|_| "devhub".into()),
            integration_encryption_key: std::sync::Arc::from(encryption_key),
            cron_secret: Arc::from(cron.into_bytes()),
            cors_origins: normalized_origins,
        })
    }
}
