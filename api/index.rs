use devhub_backend::{AppState, app, config::Config};
use tower::ServiceBuilder;
use tracing_subscriber::EnvFilter;
use vercel_runtime::{Error, axum::VercelLayer};

#[tokio::main]
async fn main() -> Result<(), Error> {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .init();
    let config = Config::from_env()?;
    let state = AppState::connect(config).await?;
    let service = ServiceBuilder::new()
        .layer(VercelLayer::new())
        .service(app(state));
    vercel_runtime::run(service).await
}
