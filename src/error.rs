use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde::Serialize;

#[derive(Debug, thiserror::Error)]
pub enum ApiError {
    #[error("unauthorized")]
    Unauthorized,
    #[error("not found")]
    NotFound,
    #[error("invalid request: {0}")]
    Validation(String),
    #[error("integration is not configured: {0}")]
    NotConfigured(&'static str),
    #[error("synchronization already running")]
    SyncInProgress,
    #[error("synchronization timed out")]
    SyncTimeout,
    #[error("provider request failed: {0}")]
    Provider(String),
    #[error("internal server error")]
    Internal(#[from] sqlx::Error),
    #[error("internal server error")]
    Other(#[from] anyhow::Error),
}

#[derive(Serialize)]
struct ErrorEnvelope {
    error: ErrorBody,
}
#[derive(Serialize)]
struct ErrorBody {
    code: &'static str,
    message: String,
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let (status, code) = match &self {
            Self::Unauthorized => (StatusCode::UNAUTHORIZED, "unauthorized"),
            Self::NotFound => (StatusCode::NOT_FOUND, "not_found"),
            Self::Validation(_) => (StatusCode::BAD_REQUEST, "invalid_request"),
            Self::NotConfigured(_) => (
                StatusCode::SERVICE_UNAVAILABLE,
                "integration_not_configured",
            ),
            Self::Provider(_) => (StatusCode::BAD_GATEWAY, "provider_error"),
            Self::SyncInProgress => (StatusCode::CONFLICT, "sync_in_progress"),
            Self::SyncTimeout => (StatusCode::GATEWAY_TIMEOUT, "sync_timeout"),
            Self::Internal(_) | Self::Other(_) => {
                (StatusCode::INTERNAL_SERVER_ERROR, "internal_error")
            }
        };
        // Provider errors are deliberately redacted: upstream bodies can contain sensitive data.
        let message = match &self {
            Self::Unauthorized => "A valid bearer token is required".into(),
            Self::NotFound => "Resource not found".into(),
            Self::Validation(s) => s.clone(),
            Self::NotConfigured(name) => format!("{name} is not configured"),
            Self::Provider(_) => "The external provider request failed".into(),
            Self::SyncInProgress => "Synchronization is already running".into(),
            Self::SyncTimeout => "Synchronization timed out. Cached data is still available".into(),
            Self::Internal(_) | Self::Other(_) => "An internal error occurred".into(),
        };
        (
            status,
            Json(ErrorEnvelope {
                error: ErrorBody { code, message },
            }),
        )
            .into_response()
    }
}
