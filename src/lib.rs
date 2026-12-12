pub mod activity_score;
pub mod config;
mod error;

use aes_gcm::{Aes256Gcm, KeyInit, Nonce, aead::Aead};
use axum::{
    Json, Router,
    extract::{Path, Query, State},
    http::{HeaderValue, StatusCode, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post, put},
};
use chrono::{DateTime, Utc};
use config::Config;
use error::ApiError;
use jsonwebtoken::{Algorithm, DecodingKey, Validation, decode};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{FromRow, PgPool, postgres::PgPoolOptions};
use std::time::Duration;
use tower_http::{
    cors::{AllowOrigin, CorsLayer},
    limit::RequestBodyLimitLayer,
    set_header::SetResponseHeaderLayer,
    trace::TraceLayer,
};
use uuid::Uuid;

#[derive(Clone)]
pub struct AppState {
    pub pool: PgPool,
    pub config: Config,
    http: reqwest::Client,
}

impl AppState {
    pub async fn connect(config: Config) -> anyhow::Result<Self> {
        let pool = PgPoolOptions::new()
            .max_connections(8)
            .acquire_timeout(Duration::from_secs(10))
            .after_connect(|conn, _meta| {
                Box::pin(async move {
                    sqlx::query("CREATE SCHEMA IF NOT EXISTS devhub")
                        .execute(&mut *conn)
                        .await?;
                    sqlx::query("SET search_path TO devhub, public")
                        .execute(&mut *conn)
                        .await?;
                    Ok(())
                })
            })
            .connect(&config.database_url)
            .await?;
        sqlx::migrate!().run(&pool).await?;
        let http = reqwest::Client::builder()
            .user_agent("DevHub/0.1 (+https://github.com/BintangXD112/DevHub)")
            .timeout(Duration::from_secs(20))
            .https_only(true)
            .build()?;
        Ok(Self { pool, config, http })
    }
}

#[derive(Debug, Clone)]
struct AuthUser {
    id: Uuid,
    email: Option<String>,
    name: Option<String>,
}

#[derive(Debug, Deserialize)]
struct Claims {
    sub: Uuid,
    exp: usize,
    email: Option<String>,
    name: Option<String>,
}

pub fn app(state: AppState) -> Router {
    let origins: Vec<HeaderValue> = state
        .config
        .cors_origins
        .iter()
        .filter_map(|s| HeaderValue::from_str(s).ok())
        .collect();
    let cors = CorsLayer::new()
        .allow_origin(AllowOrigin::list(origins))
        .allow_methods([
            axum::http::Method::GET,
            axum::http::Method::POST,
            axum::http::Method::PUT,
            axum::http::Method::PATCH,
            axum::http::Method::DELETE,
            axum::http::Method::OPTIONS,
        ])
        .allow_headers([header::AUTHORIZATION, header::CONTENT_TYPE])
        .allow_credentials(true)
        .max_age(Duration::from_secs(600));
    let protected = Router::new()
        .route("/api/v1/me", get(me))
        .route("/api/v1/projects", get(list_projects).post(create_project))
        .route(
            "/api/v1/projects/{id}",
            get(get_project).put(update_project).delete(delete_project),
        )
        .route("/api/v1/projects/{id}/activity", get(project_activity))
        .route("/api/v1/projects/{id}/commits", get(project_commits))
        .route(
            "/api/v1/projects/{id}/deployments",
            get(project_deployments),
        )
        .route(
            "/api/v1/projects/{id}/notes",
            get(list_notes).post(create_note),
        )
        .route("/api/v1/notes/{id}", put(update_note).delete(delete_note))
        .route("/api/v1/deployments", get(list_deployments))
        .route("/api/v1/projects/{id}/vercel", put(map_vercel_project))
        .route("/api/v1/activity", get(list_activity))
        .route("/api/v1/dashboard/stats", get(dashboard_stats))
        .route("/api/v1/dashboard", get(dashboard_stats))
        .route("/api/v1/snippets", get(list_snippets).post(create_snippet))
        .route(
            "/api/v1/snippets/{id}",
            get(get_snippet)
                .put(update_snippet)
                .patch(update_snippet)
                .delete(delete_snippet),
        )
        .route("/api/v1/snippets/{id}/versions", get(snippet_versions))
        .route("/api/v1/snippets/{id}/copy", post(copy_snippet))
        .route("/api/v1/tags", get(list_tags))
        .route("/api/v1/search", get(search))
        .route("/api/v1/integrations", get(integrations))
        .route(
            "/api/v1/integrations/{provider}",
            put(save_integration).delete(delete_integration),
        )
        .route("/api/v1/sync/github", post(sync_github))
        .route("/api/v1/sync/vercel", post(sync_vercel))
        .route_layer(middleware::from_fn_with_state(state.clone(), authenticate));
    Router::new()
        .route("/api/health", get(health))
        .merge(protected)
        .route("/api/v1/sync", get(cron_sync).post(cron_sync))
        .fallback(fallback_rewrite)
        .with_state(state.clone())
        .layer(RequestBodyLimitLayer::new(1_100_000))
        .layer(cors)
        .layer(SetResponseHeaderLayer::if_not_present(
            header::X_CONTENT_TYPE_OPTIONS,
            HeaderValue::from_static("nosniff"),
        ))
        .layer(SetResponseHeaderLayer::if_not_present(
            header::X_FRAME_OPTIONS,
            HeaderValue::from_static("DENY"),
        ))
        .layer(SetResponseHeaderLayer::if_not_present(
            header::REFERRER_POLICY,
            HeaderValue::from_static("no-referrer"),
        ))
        .layer(TraceLayer::new_for_http())
}

async fn fallback_rewrite(
    State(state): State<AppState>,
    mut request: axum::http::Request<axum::body::Body>,
) -> Response {
    let original = request.uri().path().to_string();
    let (path, query) = if original == "/api/index" {
        let pairs = request
            .uri()
            .query()
            .map(|q| url::form_urlencoded::parse(q.as_bytes()).collect::<Vec<_>>())
            .unwrap_or_default();
        let Some((_, route)) = pairs.iter().find(|(k, _)| k == "route") else {
            return ApiError::NotFound.into_response();
        };
        let route = route.trim_matches('/');
        if route.split('/').any(|part| part == "..") {
            return ApiError::NotFound.into_response();
        }
        let path = if route == "health" {
            "/api/health".to_string()
        } else {
            format!("/api/v1/{route}")
        };
        let query = url::form_urlencoded::Serializer::new(String::new())
            .extend_pairs(pairs.iter().filter(|(k, _)| k != "route"))
            .finish();
        (path, query)
    } else if original == "/v1" || original.starts_with("/v1/") {
        (
            format!("/api/v1{}", original.strip_prefix("/v1").unwrap_or("")),
            request.uri().query().unwrap_or("").to_string(),
        )
    } else {
        return ApiError::NotFound.into_response();
    };
    let uri = if query.is_empty() {
        path
    } else {
        format!("{path}?{query}")
    };
    match uri.parse() {
        Ok(uri) => *request.uri_mut() = uri,
        Err(_) => return ApiError::NotFound.into_response(),
    }
    use tower::ServiceExt;
    match app(state).oneshot(request).await {
        Ok(response) => response,
        Err(never) => match never {},
    }
}

async fn authenticate(
    State(state): State<AppState>,
    mut request: axum::http::Request<axum::body::Body>,
    next: Next,
) -> Response {
    let bearer = request
        .headers()
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "));
    let cookie = request
        .headers()
        .get(header::COOKIE)
        .and_then(|v| v.to_str().ok())
        .and_then(|all| {
            all.split(';')
                .filter_map(|pair| pair.trim().split_once('='))
                .find_map(|(key, value)| {
                    if key == "__Host-devhub_session" || key == "devhub_session" {
                        Some(value)
                    } else {
                        None
                    }
                })
        });
    let Some(raw) = bearer.or(cookie) else {
        return ApiError::Unauthorized.into_response();
    };
    if bearer.is_none()
        && !matches!(
            *request.method(),
            axum::http::Method::GET | axum::http::Method::HEAD | axum::http::Method::OPTIONS
        )
    {
        let origin = request
            .headers()
            .get(header::ORIGIN)
            .and_then(|v| v.to_str().ok());
        if !origin.is_some_and(|origin| {
            state
                .config
                .cors_origins
                .iter()
                .any(|allowed| allowed == origin)
        }) {
            return ApiError::Unauthorized.into_response();
        }
    }
    let mut validation = Validation::new(Algorithm::HS256);
    validation.set_issuer(&[state.config.jwt_issuer.as_str()]);
    let token = match decode::<Claims>(
        raw,
        &DecodingKey::from_secret(&state.config.auth_jwt_secret),
        &validation,
    ) {
        Ok(token) => token,
        Err(_) => return ApiError::Unauthorized.into_response(),
    };
    let claims = token.claims;
    if claims.exp == 0 {
        return ApiError::Unauthorized.into_response();
    }
    let inserted = sqlx::query("INSERT INTO users (id,email,display_name) VALUES ($1,$2,$3) ON CONFLICT (id) DO UPDATE SET email=COALESCE(EXCLUDED.email,users.email), display_name=COALESCE(EXCLUDED.display_name,users.display_name), updated_at=now()")
        .bind(claims.sub).bind(&claims.email).bind(&claims.name).execute(&state.pool).await;
    if let Err(error) = inserted {
        return ApiError::Internal(error).into_response();
    }
    request.extensions_mut().insert(AuthUser {
        id: claims.sub,
        email: claims.email,
        name: claims.name,
    });
    next.run(request).await
}

async fn health() -> Json<Value> {
    Json(json!({"data":{"status":"ok"}}))
}
async fn me(axum::Extension(user): axum::Extension<AuthUser>) -> Json<Value> {
    Json(json!({"data":{"id":user.id,"email":user.email,"name":user.name}}))
}

#[derive(Serialize, FromRow)]
struct Project {
    id: Uuid,
    name: String,
    description: Option<String>,
    color: Option<String>,
    archived: bool,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
}
#[derive(Deserialize, validator::Validate)]
struct ProjectInput {
    #[validate(length(min = 1, max = 160))]
    name: String,
    #[validate(length(max = 2000))]
    description: Option<String>,
    #[validate(length(max = 32))]
    color: Option<String>,
    archived: Option<bool>,
}
#[derive(Deserialize)]
struct Page {
    limit: Option<i64>,
    offset: Option<i64>,
    sort: Option<String>,
    order: Option<String>,
    archived: Option<bool>,
}
fn pagination(limit: Option<i64>, offset: Option<i64>) -> (i64, i64) {
    (
        limit.unwrap_or(20).clamp(1, 100),
        offset.unwrap_or(0).max(0),
    )
}
fn validate<T: validator::Validate>(value: &T) -> Result<(), ApiError> {
    value
        .validate()
        .map_err(|e| ApiError::Validation(e.to_string()))
}
async fn list_projects(
    State(s): State<AppState>,
    axum::Extension(u): axum::Extension<AuthUser>,
    Query(p): Query<Page>,
) -> Result<Json<Value>, ApiError> {
    let (l, o) = pagination(p.limit, p.offset);
    let sort = match p.sort.as_deref() {
        Some("name") => "name",
        Some("created_at") => "created_at",
        _ => "updated_at",
    };
    let order = if p.order.as_deref() == Some("asc") {
        "ASC"
    } else {
        "DESC"
    };
    let sql = format!(
        "SELECT id,name,description,color,archived,created_at,updated_at FROM projects WHERE user_id=$1 AND ($2::bool IS NULL OR archived=$2) ORDER BY {sort} {order} LIMIT $3 OFFSET $4"
    );
    let rows = sqlx::query_as::<_, Project>(&sql)
        .bind(u.id)
        .bind(p.archived)
        .bind(l)
        .bind(o)
        .fetch_all(&s.pool)
        .await?;
    let total = sqlx::query_scalar::<_, i64>(
        "SELECT count(*) FROM projects WHERE user_id=$1 AND ($2::bool IS NULL OR archived=$2)",
    )
    .bind(u.id)
    .bind(p.archived)
    .fetch_one(&s.pool)
    .await?;
    Ok(Json(
        json!({"data":rows,"meta":{"limit":l,"offset":o,"total":total}}),
    ))
}
async fn create_project(
    State(s): State<AppState>,
    axum::Extension(u): axum::Extension<AuthUser>,
    Json(i): Json<ProjectInput>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    validate(&i)?;
    let p=sqlx::query_as::<_,Project>("INSERT INTO projects(user_id,name,description,color,archived) VALUES($1,$2,$3,$4,COALESCE($5,false)) RETURNING id,name,description,color,archived,created_at,updated_at").bind(u.id).bind(i.name).bind(i.description).bind(i.color).bind(i.archived).fetch_one(&s.pool).await?;
    Ok((StatusCode::CREATED, Json(json!({"data":p}))))
}
async fn get_project(
    State(s): State<AppState>,
    axum::Extension(u): axum::Extension<AuthUser>,
    Path(id): Path<Uuid>,
) -> Result<Json<Value>, ApiError> {
    let p=sqlx::query_as::<_,Project>("SELECT id,name,description,color,archived,created_at,updated_at FROM projects WHERE id=$1 AND user_id=$2").bind(id).bind(u.id).fetch_optional(&s.pool).await?.ok_or(ApiError::NotFound)?;
    let repo=sqlx::query_as::<_,Repository>("SELECT id,github_id,owner,name,full_name,description,visibility,default_branch,primary_language,topics,html_url,created_at_provider,updated_at_provider,pushed_at,open_issues_count,last_synced_at FROM github_repositories WHERE project_id=$1 AND user_id=$2").bind(id).bind(u.id).fetch_optional(&s.pool).await?;
    let vp=sqlx::query_as::<_,VercelProject>("SELECT id,provider_project_id,name,framework,git_repo,production_domain,last_synced_at FROM vercel_projects WHERE project_id=$1 AND user_id=$2").bind(id).bind(u.id).fetch_optional(&s.pool).await?;
    let activity_score = project_score(&s, u.id, id).await?;
    Ok(Json(
        json!({"data":{"project":p,"github":repo,"vercel":vp,"activity":activity_score}}),
    ))
}
async fn project_score(
    s: &AppState,
    user: Uuid,
    project: Uuid,
) -> Result<activity_score::ActivityScore, ApiError> {
    use sqlx::Row;
    let rows=sqlx::query("SELECT activity_type,metadata,occurred_at FROM activities WHERE user_id=$1 AND project_id=$2 ORDER BY occurred_at DESC LIMIT 500").bind(user).bind(project).fetch_all(&s.pool).await?;
    let signals = rows
        .into_iter()
        .filter_map(|r| {
            let ty = r.try_get::<String, _>("activity_type").ok()?;
            let metadata = r.try_get::<Value, _>("metadata").ok()?;
            let at = r.try_get::<DateTime<Utc>, _>("occurred_at").ok()?;
            let kind = match ty.as_str() {
                "commit" => activity_score::SignalKind::Commit,
                "pull_request" => activity_score::SignalKind::PullRequest,
                "issue" => activity_score::SignalKind::Issue,
                "deployment" => match metadata.get("state").and_then(Value::as_str) {
                    Some("READY") => activity_score::SignalKind::SuccessfulDeployment,
                    Some("ERROR" | "CANCELED") => activity_score::SignalKind::FailedDeployment,
                    _ => return None,
                },
                "created" if metadata.get("noteId").is_some() => activity_score::SignalKind::Note,
                "created" if metadata.get("snippetId").is_some() => {
                    activity_score::SignalKind::Snippet
                }
                _ => return None,
            };
            Some(activity_score::Signal { kind, at })
        })
        .collect::<Vec<_>>();
    Ok(activity_score::score_activity(&signals, Utc::now()))
}
async fn update_project(
    State(s): State<AppState>,
    axum::Extension(u): axum::Extension<AuthUser>,
    Path(id): Path<Uuid>,
    Json(i): Json<ProjectInput>,
) -> Result<Json<Value>, ApiError> {
    validate(&i)?;
    let p=sqlx::query_as::<_,Project>("UPDATE projects SET name=$3,description=$4,color=$5,archived=COALESCE($6,archived),updated_at=now() WHERE id=$1 AND user_id=$2 RETURNING id,name,description,color,archived,created_at,updated_at").bind(id).bind(u.id).bind(i.name).bind(i.description).bind(i.color).bind(i.archived).fetch_optional(&s.pool).await?.ok_or(ApiError::NotFound)?;
    Ok(Json(json!({"data":p})))
}
async fn delete_project(
    State(s): State<AppState>,
    axum::Extension(u): axum::Extension<AuthUser>,
    Path(id): Path<Uuid>,
) -> Result<StatusCode, ApiError> {
    let r = sqlx::query("DELETE FROM projects WHERE id=$1 AND user_id=$2")
        .bind(id)
        .bind(u.id)
        .execute(&s.pool)
        .await?;
    if r.rows_affected() == 0 {
        return Err(ApiError::NotFound);
    }
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Serialize, FromRow)]
struct Repository {
    id: Uuid,
    github_id: i64,
    owner: String,
    name: String,
    full_name: String,
    description: Option<String>,
    visibility: String,
    default_branch: Option<String>,
    primary_language: Option<String>,
    topics: Vec<String>,
    html_url: String,
    created_at_provider: Option<DateTime<Utc>>,
    updated_at_provider: Option<DateTime<Utc>>,
    pushed_at: Option<DateTime<Utc>>,
    open_issues_count: i32,
    last_synced_at: Option<DateTime<Utc>>,
}
#[derive(Serialize, FromRow)]
struct VercelProject {
    id: Uuid,
    provider_project_id: String,
    name: String,
    framework: Option<String>,
    git_repo: Option<String>,
    production_domain: Option<String>,
    last_synced_at: Option<DateTime<Utc>>,
}
async fn map_vercel_project(
    State(s): State<AppState>,
    axum::Extension(u): axum::Extension<AuthUser>,
    Path(project_id): Path<Uuid>,
    Json(body): Json<MapVercel>,
) -> Result<Json<Value>, ApiError> {
    ensure_project(&s, u.id, project_id).await?;
    let changed = sqlx::query("UPDATE vercel_projects SET project_id=$3,updated_at=now() WHERE provider_project_id=$1 AND user_id=$2")
    .bind(body.vercel_project_id).bind(u.id).bind(project_id)
    .execute(&s.pool)
    .await?;
    if changed.rows_affected() == 0 {
        return Err(ApiError::NotFound);
    }
    Ok(Json(json!({"data":{"mapped":true}})))
}
#[derive(Deserialize)]
struct MapVercel {
    vercel_project_id: String,
}

#[derive(Serialize, FromRow)]
struct Activity {
    id: Uuid,
    project_id: Option<Uuid>,
    source: String,
    activity_type: String,
    title: String,
    metadata: Value,
    occurred_at: DateTime<Utc>,
    external_url: Option<String>,
}
async fn list_activity(
    State(s): State<AppState>,
    axum::Extension(u): axum::Extension<AuthUser>,
    Query(p): Query<Page>,
) -> Result<Json<Value>, ApiError> {
    let (l, o) = pagination(p.limit, p.offset);
    let rows=sqlx::query_as::<_,Activity>("SELECT id,project_id,source,activity_type,title,metadata,occurred_at,external_url FROM activities WHERE user_id=$1 ORDER BY occurred_at DESC,id DESC LIMIT $2 OFFSET $3").bind(u.id).bind(l).bind(o).fetch_all(&s.pool).await?;
    let total = sqlx::query_scalar::<_, i64>("SELECT count(*) FROM activities WHERE user_id=$1")
        .bind(u.id)
        .fetch_one(&s.pool)
        .await?;
    Ok(Json(
        json!({"data":rows,"meta":{"limit":l,"offset":o,"total":total}}),
    ))
}
async fn project_activity(
    State(s): State<AppState>,
    axum::Extension(u): axum::Extension<AuthUser>,
    Path(id): Path<Uuid>,
    Query(p): Query<Page>,
) -> Result<Json<Value>, ApiError> {
    ensure_project(&s, u.id, id).await?;
    let (l, o) = pagination(p.limit, p.offset);
    let rows=sqlx::query_as::<_,Activity>("SELECT id,project_id,source,activity_type,title,metadata,occurred_at,external_url FROM activities WHERE user_id=$1 AND project_id=$2 ORDER BY occurred_at DESC,id DESC LIMIT $3 OFFSET $4").bind(u.id).bind(id).bind(l).bind(o).fetch_all(&s.pool).await?;
    Ok(Json(json!({"data":rows,"meta":{"limit":l,"offset":o}})))
}
#[derive(Serialize, FromRow)]
struct CommitRecord {
    id: Uuid,
    repository_id: Uuid,
    sha: String,
    message: String,
    author_name: Option<String>,
    author_email: Option<String>,
    committed_at: DateTime<Utc>,
    html_url: String,
    additions: Option<i32>,
    deletions: Option<i32>,
}
async fn project_commits(
    State(s): State<AppState>,
    axum::Extension(u): axum::Extension<AuthUser>,
    Path(pid): Path<Uuid>,
    Query(p): Query<Page>,
) -> Result<Json<Value>, ApiError> {
    ensure_project(&s, u.id, pid).await?;
    let (l, o) = pagination(p.limit, p.offset);
    let rows=sqlx::query_as::<_,CommitRecord>("SELECT c.id,c.repository_id,c.sha,c.message,c.author_name,c.author_email,c.committed_at,c.html_url,c.additions,c.deletions FROM commits c JOIN github_repositories r ON r.id=c.repository_id WHERE c.user_id=$1 AND r.project_id=$2 ORDER BY c.committed_at DESC LIMIT $3 OFFSET $4").bind(u.id).bind(pid).bind(l).bind(o).fetch_all(&s.pool).await?;
    let total=sqlx::query_scalar::<_,i64>("SELECT count(*) FROM commits c JOIN github_repositories r ON r.id=c.repository_id WHERE c.user_id=$1 AND r.project_id=$2").bind(u.id).bind(pid).fetch_one(&s.pool).await?;
    Ok(Json(
        json!({"data":rows,"meta":{"limit":l,"offset":o,"total":total}}),
    ))
}
async fn project_deployments(
    State(s): State<AppState>,
    axum::Extension(u): axum::Extension<AuthUser>,
    Path(pid): Path<Uuid>,
    Query(p): Query<Page>,
) -> Result<Json<Value>, ApiError> {
    ensure_project(&s, u.id, pid).await?;
    let (l, o) = pagination(p.limit, p.offset);
    let rows=sqlx::query("SELECT d.id,d.provider_deployment_id,d.state,d.target,d.url,d.source,d.commit_sha,d.commit_message,d.error_message,d.created_at_provider,d.ready_at,v.name AS project_name FROM deployments d JOIN vercel_projects v ON v.id=d.vercel_project_id WHERE d.user_id=$1 AND v.project_id=$2 ORDER BY d.created_at_provider DESC LIMIT $3 OFFSET $4").bind(u.id).bind(pid).bind(l).bind(o).fetch_all(&s.pool).await?;
    let mut data = Vec::new();
    for r in rows {
        use sqlx::Row;
        data.push(json!({"id":r.try_get::<Uuid,_>("id")?,"provider_deployment_id":r.try_get::<String,_>("provider_deployment_id")?,"state":r.try_get::<String,_>("state")?,"target":r.try_get::<Option<String>,_>("target")?,"url":r.try_get::<Option<String>,_>("url")?,"source":r.try_get::<Option<String>,_>("source")?,"commit_sha":r.try_get::<Option<String>,_>("commit_sha")?,"commit_message":r.try_get::<Option<String>,_>("commit_message")?,"error_message":r.try_get::<Option<String>,_>("error_message")?,"created_at":r.try_get::<DateTime<Utc>,_>("created_at_provider")?,"ready_at":r.try_get::<Option<DateTime<Utc>>,_>("ready_at")?,"project_name":r.try_get::<String,_>("project_name")?}));
    }
    let total=sqlx::query_scalar::<_,i64>("SELECT count(*) FROM deployments d JOIN vercel_projects v ON v.id=d.vercel_project_id WHERE d.user_id=$1 AND v.project_id=$2").bind(u.id).bind(pid).fetch_one(&s.pool).await?;
    Ok(Json(
        json!({"data":data,"meta":{"limit":l,"offset":o,"total":total}}),
    ))
}
async fn ensure_project(s: &AppState, user: Uuid, id: Uuid) -> Result<(), ApiError> {
    if !sqlx::query_scalar::<_, bool>(
        "SELECT EXISTS(SELECT 1 FROM projects WHERE id=$1 AND user_id=$2)",
    )
    .bind(id)
    .bind(user)
    .fetch_one(&s.pool)
    .await?
    {
        Ok(())
    } else {
        Err(ApiError::NotFound)
    }
}
async fn dashboard_stats(
    State(s): State<AppState>,
    axum::Extension(u): axum::Extension<AuthUser>,
) -> Result<Json<Value>, ApiError> {
    let projects = sqlx::query_scalar::<_, i64>(
        "SELECT count(*) FROM projects WHERE user_id=$1 AND NOT archived",
    )
    .bind(u.id)
    .fetch_one(&s.pool)
    .await?;
    let snippets = sqlx::query_scalar::<_, i64>("SELECT count(*) FROM snippets WHERE user_id=$1")
        .bind(u.id)
        .fetch_one(&s.pool)
        .await?;
    let failed = sqlx::query_scalar::<_, i64>(
        "SELECT count(*) FROM deployments WHERE user_id=$1 AND state='ERROR'",
    )
    .bind(u.id)
    .fetch_one(&s.pool)
    .await?;
    let recent = sqlx::query_scalar::<_, i64>(
        "SELECT count(*) FROM activities WHERE user_id=$1 AND occurred_at>now()-interval '7 days'",
    )
    .bind(u.id)
    .fetch_one(&s.pool)
    .await?;
    Ok(Json(
        json!({"data":{"projects":projects,"snippets":snippets,"failed_deployments":failed,"activity_last_7_days":recent}}),
    ))
}

#[derive(Serialize, FromRow)]
struct Snippet {
    id: Uuid,
    project_id: Option<Uuid>,
    title: String,
    description: Option<String>,
    content: String,
    language: Option<String>,
    favorite: bool,
    pinned: bool,
    copy_count: i64,
    version: i32,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
}
#[derive(Deserialize, validator::Validate)]
struct SnippetInput {
    #[validate(length(min = 1, max = 200))]
    title: String,
    #[validate(length(max = 2000))]
    description: Option<String>,
    #[validate(length(max = 1000000))]
    content: String,
    #[validate(length(max = 80))]
    language: Option<String>,
    project_id: Option<Uuid>,
    favorite: Option<bool>,
    pinned: Option<bool>,
    tags: Option<Vec<String>>,
}
#[derive(Deserialize)]
struct SnippetFilter {
    limit: Option<i64>,
    offset: Option<i64>,
    q: Option<String>,
    tag: Option<String>,
    project_id: Option<Uuid>,
    favorite: Option<bool>,
    pinned: Option<bool>,
}
async fn list_snippets(
    State(s): State<AppState>,
    axum::Extension(u): axum::Extension<AuthUser>,
    Query(p): Query<SnippetFilter>,
) -> Result<Json<Value>, ApiError> {
    let (l, o) = pagination(p.limit, p.offset);
    let q = p.q.unwrap_or_default();
    let rows=sqlx::query_as::<_,Snippet>("SELECT DISTINCT s.id,s.project_id,s.title,s.description,s.content,s.language,s.favorite,s.pinned,s.copy_count,s.version,s.created_at,s.updated_at FROM snippets s LEFT JOIN snippet_tags st ON st.snippet_id=s.id LEFT JOIN tags t ON t.id=st.tag_id WHERE s.user_id=$1 AND ($2='' OR s.title ILIKE '%'||$2||'%' OR s.description ILIKE '%'||$2||'%' OR s.content ILIKE '%'||$2||'%') AND ($3::uuid IS NULL OR s.project_id=$3) AND ($4::bool IS NULL OR s.favorite=$4) AND ($5::bool IS NULL OR s.pinned=$5) AND ($6::text IS NULL OR t.name=$6) ORDER BY s.pinned DESC,s.updated_at DESC LIMIT $7 OFFSET $8").bind(u.id).bind(q).bind(p.project_id).bind(p.favorite).bind(p.pinned).bind(p.tag).bind(l).bind(o).fetch_all(&s.pool).await?;
    Ok(Json(json!({"data":rows,"meta":{"limit":l,"offset":o}})))
}
async fn create_snippet(
    State(s): State<AppState>,
    axum::Extension(u): axum::Extension<AuthUser>,
    Json(i): Json<SnippetInput>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    validate(&i)?;
    if let Some(id) = i.project_id {
        ensure_project(&s, u.id, id).await?
    }
    let mut tx = s.pool.begin().await?;
    let row=sqlx::query_as::<_,Snippet>("INSERT INTO snippets(user_id,project_id,title,description,content,language,favorite,pinned) VALUES($1,$2,$3,$4,$5,$6,COALESCE($7,false),COALESCE($8,false)) RETURNING id,project_id,title,description,content,language,favorite,pinned,copy_count,version,created_at,updated_at").bind(u.id).bind(i.project_id).bind(i.title).bind(i.description).bind(i.content).bind(i.language).bind(i.favorite).bind(i.pinned).fetch_one(&mut *tx).await?;
    sqlx::query("INSERT INTO snippet_versions(snippet_id,version,title,description,content,language) VALUES($1,1,$2,$3,$4,$5)").bind(row.id).bind(&row.title).bind(&row.description).bind(&row.content).bind(&row.language).execute(&mut *tx).await?;
    save_tags(&mut tx, u.id, row.id, i.tags.unwrap_or_default()).await?;
    sqlx::query("INSERT INTO activities(user_id,project_id,source,activity_type,title,metadata,occurred_at,dedupe_key) VALUES($1,$2,'snippet','created',$3,jsonb_build_object('snippetId',$4),now(),$5)").bind(u.id).bind(row.project_id).bind(format!("Snippet created: {}",row.title)).bind(row.id).bind(format!("snippet:{}:created",row.id)).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(json!({"data":row}))))
}
async fn get_snippet(
    State(s): State<AppState>,
    axum::Extension(u): axum::Extension<AuthUser>,
    Path(id): Path<Uuid>,
) -> Result<Json<Value>, ApiError> {
    let row=sqlx::query_as::<_,Snippet>("SELECT id,project_id,title,description,content,language,favorite,pinned,copy_count,version,created_at,updated_at FROM snippets WHERE id=$1 AND user_id=$2").bind(id).bind(u.id).fetch_optional(&s.pool).await?.ok_or(ApiError::NotFound)?;
    let tags=sqlx::query_scalar::<_,String>("SELECT t.name FROM tags t JOIN snippet_tags st ON st.tag_id=t.id WHERE st.snippet_id=$1 AND st.user_id=$2 ORDER BY t.name").bind(id).bind(u.id).fetch_all(&s.pool).await?;
    Ok(Json(json!({"data":{"snippet":row,"tags":tags}})))
}
async fn update_snippet(
    State(s): State<AppState>,
    axum::Extension(u): axum::Extension<AuthUser>,
    Path(id): Path<Uuid>,
    Json(i): Json<SnippetInput>,
) -> Result<Json<Value>, ApiError> {
    validate(&i)?;
    if let Some(pid) = i.project_id {
        ensure_project(&s, u.id, pid).await?
    }
    let mut tx = s.pool.begin().await?;
    let row=sqlx::query_as::<_,Snippet>("UPDATE snippets SET project_id=$3,title=$4,description=$5,content=$6,language=$7,favorite=COALESCE($8,favorite),pinned=COALESCE($9,pinned),version=version+1,updated_at=now() WHERE id=$1 AND user_id=$2 RETURNING id,project_id,title,description,content,language,favorite,pinned,copy_count,version,created_at,updated_at").bind(id).bind(u.id).bind(i.project_id).bind(i.title).bind(i.description).bind(i.content).bind(i.language).bind(i.favorite).bind(i.pinned).fetch_optional(&mut *tx).await?.ok_or(ApiError::NotFound)?;
    sqlx::query("INSERT INTO snippet_versions(snippet_id,version,title,description,content,language) VALUES($1,$2,$3,$4,$5,$6)").bind(row.id).bind(row.version).bind(&row.title).bind(&row.description).bind(&row.content).bind(&row.language).execute(&mut *tx).await?;
    sqlx::query("DELETE FROM snippet_tags WHERE snippet_id=$1 AND user_id=$2")
        .bind(id)
        .bind(u.id)
        .execute(&mut *tx)
        .await?;
    save_tags(&mut tx, u.id, id, i.tags.unwrap_or_default()).await?;
    tx.commit().await?;
    Ok(Json(json!({"data":row})))
}
async fn delete_snippet(
    State(s): State<AppState>,
    axum::Extension(u): axum::Extension<AuthUser>,
    Path(id): Path<Uuid>,
) -> Result<StatusCode, ApiError> {
    let r = sqlx::query("DELETE FROM snippets WHERE id=$1 AND user_id=$2")
        .bind(id)
        .bind(u.id)
        .execute(&s.pool)
        .await?;
    if r.rows_affected() == 0 {
        return Err(ApiError::NotFound);
    }
    Ok(StatusCode::NO_CONTENT)
}
async fn snippet_versions(
    State(s): State<AppState>,
    axum::Extension(u): axum::Extension<AuthUser>,
    Path(id): Path<Uuid>,
    Query(p): Query<Page>,
) -> Result<Json<Value>, ApiError> {
    if sqlx::query_scalar::<_, bool>(
        "SELECT EXISTS(SELECT 1 FROM snippets WHERE id=$1 AND user_id=$2)",
    )
    .bind(id)
    .bind(u.id)
    .fetch_one(&s.pool)
    .await?
    {
        return Err(ApiError::NotFound);
    }
    let (l, o) = pagination(p.limit, p.offset);
    let rows=sqlx::query("SELECT version,title,description,content,language,created_at FROM snippet_versions WHERE snippet_id=$1 ORDER BY version DESC LIMIT $2 OFFSET $3").bind(id).bind(l).bind(o).fetch_all(&s.pool).await?;
    let mut data = Vec::new();
    for r in rows {
        use sqlx::Row;
        data.push(json!({"version":r.try_get::<i32,_>("version")?,"title":r.try_get::<String,_>("title")?,"description":r.try_get::<Option<String>,_>("description")?,"content":r.try_get::<String,_>("content")?,"language":r.try_get::<Option<String>,_>("language")?,"created_at":r.try_get::<DateTime<Utc>,_>("created_at")?}));
    }
    Ok(Json(json!({"data":data,"meta":{"limit":l,"offset":o}})))
}
async fn copy_snippet(
    State(s): State<AppState>,
    axum::Extension(u): axum::Extension<AuthUser>,
    Path(id): Path<Uuid>,
) -> Result<Json<Value>, ApiError> {
    let r=sqlx::query("UPDATE snippets SET copy_count=copy_count+1 WHERE id=$1 AND user_id=$2 RETURNING copy_count").bind(id).bind(u.id).fetch_optional(&s.pool).await?.ok_or(ApiError::NotFound)?;
    use sqlx::Row;
    Ok(Json(
        json!({"data":{"copy_count":r.try_get::<i64,_>("copy_count")?}}),
    ))
}
async fn save_tags(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    user: Uuid,
    snippet: Uuid,
    tags: Vec<String>,
) -> Result<(), ApiError> {
    if tags.len() > 20 {
        return Err(ApiError::Validation("At most 20 tags are allowed".into()));
    }
    for name in tags {
        let name = name.trim().to_lowercase();
        if name.is_empty() || name.len() > 40 {
            return Err(ApiError::Validation(
                "Tags must contain 1 to 40 characters".into(),
            ));
        }
        let id=sqlx::query_scalar::<_,Uuid>("INSERT INTO tags(user_id,name) VALUES($1,$2) ON CONFLICT(user_id,name) DO UPDATE SET name=EXCLUDED.name RETURNING id").bind(user).bind(name).fetch_one(&mut **tx).await?;
        sqlx::query("INSERT INTO snippet_tags(snippet_id,tag_id,user_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING").bind(snippet).bind(id).bind(user).execute(&mut **tx).await?;
    }
    Ok(())
}
async fn list_tags(
    State(s): State<AppState>,
    axum::Extension(u): axum::Extension<AuthUser>,
) -> Result<Json<Value>, ApiError> {
    let rows=sqlx::query("SELECT t.id,t.name,count(st.snippet_id)::bigint AS snippet_count FROM tags t LEFT JOIN snippet_tags st ON st.tag_id=t.id WHERE t.user_id=$1 GROUP BY t.id ORDER BY t.name").bind(u.id).fetch_all(&s.pool).await?;
    let mut data = Vec::new();
    for r in rows {
        use sqlx::Row;
        data.push(json!({"id":r.try_get::<Uuid,_>("id")?,"name":r.try_get::<String,_>("name")?,"snippet_count":r.try_get::<i64,_>("snippet_count")?}));
    }
    Ok(Json(json!({"data":data})))
}

#[derive(Serialize, FromRow)]
struct Note {
    id: Uuid,
    project_id: Uuid,
    title: String,
    content: String,
    note_type: String,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
}
#[derive(Deserialize, validator::Validate)]
struct NoteInput {
    #[validate(length(min = 1, max = 200))]
    title: String,
    #[validate(length(min = 1, max = 100000))]
    content: String,
    #[validate(regex(path = "NOTE_TYPE_RE"))]
    note_type: String,
}
static NOTE_TYPE_RE: std::sync::LazyLock<regex::Regex> =
    std::sync::LazyLock::new(|| regex::Regex::new("^(decision|todo|discovery|note)$").unwrap());
async fn list_notes(
    State(s): State<AppState>,
    axum::Extension(u): axum::Extension<AuthUser>,
    Path(pid): Path<Uuid>,
    Query(p): Query<Page>,
) -> Result<Json<Value>, ApiError> {
    ensure_project(&s, u.id, pid).await?;
    let (l, o) = pagination(p.limit, p.offset);
    let rows=sqlx::query_as::<_,Note>("SELECT id,project_id,title,content,note_type,created_at,updated_at FROM project_notes WHERE project_id=$1 AND user_id=$2 ORDER BY created_at DESC LIMIT $3 OFFSET $4").bind(pid).bind(u.id).bind(l).bind(o).fetch_all(&s.pool).await?;
    Ok(Json(json!({"data":rows,"meta":{"limit":l,"offset":o}})))
}
async fn create_note(
    State(s): State<AppState>,
    axum::Extension(u): axum::Extension<AuthUser>,
    Path(pid): Path<Uuid>,
    Json(i): Json<NoteInput>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    validate(&i)?;
    ensure_project(&s, u.id, pid).await?;
    let mut tx = s.pool.begin().await?;
    let n=sqlx::query_as::<_,Note>("INSERT INTO project_notes(user_id,project_id,title,content,note_type) VALUES($1,$2,$3,$4,$5) RETURNING id,project_id,title,content,note_type,created_at,updated_at").bind(u.id).bind(pid).bind(i.title).bind(i.content).bind(i.note_type).fetch_one(&mut *tx).await?;
    sqlx::query("INSERT INTO activities(user_id,project_id,source,activity_type,title,metadata,occurred_at,dedupe_key) VALUES($1,$2,'note','created',$3,jsonb_build_object('noteId',$4),now(),$5)").bind(u.id).bind(pid).bind(format!("Note created: {}",n.title)).bind(n.id).bind(format!("note:{}:created",n.id)).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(json!({"data":n}))))
}

async fn update_note(
    State(s): State<AppState>,
    axum::Extension(u): axum::Extension<AuthUser>,
    Path(id): Path<Uuid>,
    Json(i): Json<NoteInput>,
) -> Result<Json<Value>, ApiError> {
    validate(&i)?;
    let note = sqlx::query_as::<_, Note>("UPDATE project_notes SET title=$3,content=$4,note_type=$5,updated_at=now() WHERE id=$1 AND user_id=$2 RETURNING id,project_id,title,content,note_type,created_at,updated_at")
        .bind(id).bind(u.id).bind(i.title).bind(i.content).bind(i.note_type).fetch_optional(&s.pool).await?.ok_or(ApiError::NotFound)?;
    sqlx::query("INSERT INTO activities(user_id,project_id,source,activity_type,title,metadata,occurred_at,dedupe_key) VALUES($1,$2,'note','updated',$3,jsonb_build_object('noteId',$4),now(),$5)")
        .bind(u.id).bind(note.project_id).bind(format!("Note updated: {}", note.title)).bind(note.id).bind(format!("note:{}:updated:{}",note.id,note.updated_at.timestamp())).execute(&s.pool).await?;
    Ok(Json(json!({"data":note})))
}

async fn delete_note(
    State(s): State<AppState>,
    axum::Extension(u): axum::Extension<AuthUser>,
    Path(id): Path<Uuid>,
) -> Result<StatusCode, ApiError> {
    let result = sqlx::query("DELETE FROM project_notes WHERE id=$1 AND user_id=$2")
        .bind(id)
        .bind(u.id)
        .execute(&s.pool)
        .await?;
    if result.rows_affected() == 0 {
        return Err(ApiError::NotFound);
    }
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
struct DeploymentFilter {
    limit: Option<i64>,
    offset: Option<i64>,
    project_id: Option<Uuid>,
    state: Option<String>,
}
async fn list_deployments(
    State(s): State<AppState>,
    axum::Extension(u): axum::Extension<AuthUser>,
    Query(p): Query<DeploymentFilter>,
) -> Result<Json<Value>, ApiError> {
    if let Some(pid) = p.project_id {
        ensure_project(&s, u.id, pid).await?;
    }
    if let Some(state) = p.state.as_deref()
        && ![
            "READY",
            "BUILDING",
            "ERROR",
            "CANCELED",
            "QUEUED",
            "INITIALIZING",
        ]
        .contains(&state)
    {
        return Err(ApiError::Validation("Unknown deployment state".into()));
    }
    let (l, o) = pagination(p.limit, p.offset);
    let rows=sqlx::query("SELECT d.id,d.provider_deployment_id,d.state,d.target,d.url,d.source,d.commit_sha,d.commit_message,d.error_message,d.created_at_provider,d.ready_at,v.name AS project_name,v.project_id FROM deployments d JOIN vercel_projects v ON v.id=d.vercel_project_id WHERE d.user_id=$1 AND ($2::uuid IS NULL OR v.project_id=$2) AND ($3::text IS NULL OR d.state=$3) ORDER BY d.created_at_provider DESC LIMIT $4 OFFSET $5").bind(u.id).bind(p.project_id).bind(p.state).bind(l).bind(o).fetch_all(&s.pool).await?;
    let mut data = Vec::new();
    for r in rows {
        use sqlx::Row;
        data.push(json!({"id":r.try_get::<Uuid,_>("id")?,"provider_deployment_id":r.try_get::<String,_>("provider_deployment_id")?,"state":r.try_get::<String,_>("state")?,"target":r.try_get::<Option<String>,_>("target")?,"url":r.try_get::<Option<String>,_>("url")?,"source":r.try_get::<Option<String>,_>("source")?,"commit_sha":r.try_get::<Option<String>,_>("commit_sha")?,"commit_message":r.try_get::<Option<String>,_>("commit_message")?,"error_message":r.try_get::<Option<String>,_>("error_message")?,"created_at":r.try_get::<DateTime<Utc>,_>("created_at_provider")?,"ready_at":r.try_get::<Option<DateTime<Utc>>,_>("ready_at")?,"project_name":r.try_get::<String,_>("project_name")?,"project_id":r.try_get::<Option<Uuid>,_>("project_id")?}));
    }
    Ok(Json(json!({"data":data,"meta":{"limit":l,"offset":o}})))
}

#[derive(Deserialize)]
struct SearchQuery {
    q: String,
    limit: Option<i64>,
}
async fn search(
    State(s): State<AppState>,
    axum::Extension(u): axum::Extension<AuthUser>,
    Query(p): Query<SearchQuery>,
) -> Result<Json<Value>, ApiError> {
    let q = p.q.trim();
    if q.is_empty() || q.len() > 200 {
        return Err(ApiError::Validation(
            "q must contain 1 to 200 characters".into(),
        ));
    }
    let l = p.limit.unwrap_or(20).clamp(1, 50);
    let rows=sqlx::query("(SELECT 'project' AS kind,id,title AS label,COALESCE(description,'') AS detail,'/projects/'||id::text AS href,updated_at AS rank_at FROM projects WHERE user_id=$1 AND (name ILIKE '%'||$2||'%' OR description ILIKE '%'||$2||'%')) UNION ALL (SELECT 'snippet',id,title,COALESCE(description,''),'/snippets/'||id::text,updated_at FROM snippets WHERE user_id=$1 AND (title ILIKE '%'||$2||'%' OR description ILIKE '%'||$2||'%' OR content ILIKE '%'||$2||'%')) UNION ALL (SELECT 'note',id,title,left(content,180),'/projects/'||project_id::text||'?note='||id::text,updated_at FROM project_notes WHERE user_id=$1 AND (title ILIKE '%'||$2||'%' OR content ILIKE '%'||$2||'%')) ORDER BY rank_at DESC LIMIT $3").bind(u.id).bind(q).bind(l).fetch_all(&s.pool).await?;
    let mut data = Vec::new();
    for r in rows {
        use sqlx::Row;
        data.push(json!({"type":r.try_get::<String,_>("kind")?,"id":r.try_get::<Uuid,_>("id")?,"title":r.try_get::<String,_>("label")?,"description":r.try_get::<String,_>("detail")?,"href":r.try_get::<String,_>("href")?}));
    }
    Ok(Json(json!({"data":data})))
}

async fn integrations(
    State(s): State<AppState>,
    axum::Extension(u): axum::Extension<AuthUser>,
) -> Result<Json<Value>, ApiError> {
    let rows = sqlx::query("SELECT provider,status,last_sync_at,last_error,(access_token_ciphertext IS NOT NULL) AS configured FROM integration_settings WHERE user_id=$1")
    .bind(u.id)
    .fetch_all(&s.pool)
    .await?;
    use sqlx::Row;
    let mut states = json!({"github":{"configured":false,"status":"not_configured"},"vercel":{"configured":false,"status":"not_configured"}});
    for row in rows {
        let provider: String = row.try_get("provider")?;
        let value = json!({"configured":row.try_get::<bool,_>("configured")?,"status":row.try_get::<String,_>("status")?,"last_sync_at":row.try_get::<Option<DateTime<Utc>>,_>("last_sync_at")?,"last_error":row.try_get::<Option<String>,_>("last_error")?});
        if provider == "github" {
            states["github"] = value
        } else if provider == "vercel" {
            states["vercel"] = value
        }
    }
    Ok(Json(json!({"data":states})))
}

#[derive(Deserialize, validator::Validate)]
struct IntegrationInput {
    #[validate(length(min = 10, max = 500))]
    access_token: String,
    #[validate(length(max = 100))]
    team_id: Option<String>,
}
async fn save_integration(
    State(s): State<AppState>,
    axum::Extension(u): axum::Extension<AuthUser>,
    Path(provider): Path<String>,
    Json(i): Json<IntegrationInput>,
) -> Result<Json<Value>, ApiError> {
    if !["github", "vercel"].contains(&provider.as_str()) {
        return Err(ApiError::NotFound);
    }
    validate(&i)?;
    verify_provider_token(&s, &provider, &i.access_token).await?;
    let encrypted = encrypt_token(&s, i.access_token.as_bytes())?;
    sqlx::query("INSERT INTO integration_settings(user_id,provider,status,access_token_ciphertext,team_id) VALUES($1,$2,'configured',$3,$4) ON CONFLICT(user_id,provider) DO UPDATE SET status='configured',access_token_ciphertext=EXCLUDED.access_token_ciphertext,team_id=EXCLUDED.team_id,last_error=NULL,updated_at=now()")
        .bind(u.id).bind(provider).bind(encrypted).bind(i.team_id).execute(&s.pool).await?;
    Ok(Json(json!({"data":{"configured":true}})))
}
async fn verify_provider_token(s: &AppState, provider: &str, token: &str) -> Result<(), ApiError> {
    let endpoint = if provider == "github" {
        "https://api.github.com/user"
    } else {
        "https://api.vercel.com/v2/user"
    };
    let mut request = s.http.get(endpoint).bearer_auth(token);
    if provider == "github" {
        request = request
            .header("Accept", "application/vnd.github+json")
            .header("X-GitHub-Api-Version", "2022-11-28");
    }
    provider_json(request).await.map(|_| ())
}
async fn delete_integration(
    State(s): State<AppState>,
    axum::Extension(u): axum::Extension<AuthUser>,
    Path(provider): Path<String>,
) -> Result<Json<Value>, ApiError> {
    if !["github", "vercel"].contains(&provider.as_str()) {
        return Err(ApiError::NotFound);
    }
    let r=sqlx::query("UPDATE integration_settings SET status='not_configured',access_token_ciphertext=NULL,team_id=NULL,last_error=NULL,updated_at=now() WHERE user_id=$1 AND provider=$2").bind(u.id).bind(provider).execute(&s.pool).await?;
    if r.rows_affected() == 0 {
        return Err(ApiError::NotFound);
    }
    Ok(Json(json!({"data":{"configured":false}})))
}
fn encrypt_token(s: &AppState, plain: &[u8]) -> Result<Vec<u8>, ApiError> {
    let cipher = Aes256Gcm::new_from_slice(&s.config.integration_encryption_key)
        .map_err(|_| ApiError::Other(anyhow::anyhow!("integration encryption unavailable")))?;
    let id = Uuid::new_v4();
    let mut nonce = [0u8; 12];
    nonce.copy_from_slice(&id.as_bytes()[..12]);
    let encrypted = cipher
        .encrypt(Nonce::from_slice(&nonce), plain)
        .map_err(|_| ApiError::Other(anyhow::anyhow!("integration encryption failed")))?;
    Ok([nonce.as_slice(), encrypted.as_slice()].concat())
}
fn decrypt_token(s: &AppState, ciphertext: &[u8]) -> Result<String, ApiError> {
    if ciphertext.len() < 13 {
        return Err(ApiError::Other(anyhow::anyhow!(
            "invalid encrypted integration credential"
        )));
    }
    let cipher = Aes256Gcm::new_from_slice(&s.config.integration_encryption_key)
        .map_err(|_| ApiError::Other(anyhow::anyhow!("integration encryption unavailable")))?;
    let plain = cipher
        .decrypt(Nonce::from_slice(&ciphertext[..12]), &ciphertext[12..])
        .map_err(|_| {
            ApiError::Other(anyhow::anyhow!("integration credential decryption failed"))
        })?;
    String::from_utf8(plain)
        .map_err(|_| ApiError::Other(anyhow::anyhow!("invalid integration credential")))
}
async fn provider_credentials(
    s: &AppState,
    user: Uuid,
    provider: &str,
) -> Result<(String, Option<String>), ApiError> {
    use sqlx::Row;
    let row=sqlx::query("SELECT access_token_ciphertext,team_id FROM integration_settings WHERE user_id=$1 AND provider=$2").bind(user).bind(provider).fetch_optional(&s.pool).await?.ok_or(ApiError::NotConfigured("provider credential"))?;
    let cipher: Option<Vec<u8>> = row.try_get("access_token_ciphertext")?;
    let token = decrypt_token(
        s,
        &cipher.ok_or(ApiError::NotConfigured("provider credential"))?,
    )?;
    Ok((token, row.try_get("team_id")?))
}

#[derive(Serialize)]
struct SyncReport {
    provider: &'static str,
    imported: usize,
    updated: usize,
    activities: usize,
}
async fn sync_github(
    State(s): State<AppState>,
    axum::Extension(u): axum::Extension<AuthUser>,
) -> Result<Json<Value>, ApiError> {
    let (token, _) = provider_credentials(&s, u.id, "github").await?;
    begin_sync(&s, u.id, "github").await?;
    let result = sync_github_inner(&s, u.id, &token).await;
    finish_sync(&s, u.id, "github", &result).await;
    result.map(|report| Json(json!({"data":{"sync":report,"status":"succeeded"}})))
}

async fn sync_github_inner(s: &AppState, user: Uuid, token: &str) -> Result<SyncReport, ApiError> {
    let url = "https://api.github.com/user/repos?per_page=100&sort=updated&direction=desc&affiliation=owner,collaborator,organization";
    let repos = provider_json(
        s.http
            .get(url)
            .bearer_auth(token)
            .header("Accept", "application/vnd.github+json")
            .header("X-GitHub-Api-Version", "2022-11-28"),
    )
    .await?;
    let array = repos
        .as_array()
        .ok_or_else(|| ApiError::Provider("Unexpected GitHub response".into()))?;
    let mut report = SyncReport {
        provider: "github",
        imported: 0,
        updated: 0,
        activities: 0,
    };
    for repo in array {
        let Some(github_id) = repo.get("id").and_then(Value::as_i64) else {
            continue;
        };
        let Some(full_name) = repo.get("full_name").and_then(Value::as_str) else {
            continue;
        };
        let owner = repo
            .pointer("/owner/login")
            .and_then(Value::as_str)
            .unwrap_or("");
        let name = repo.get("name").and_then(Value::as_str).unwrap_or("");
        if owner.is_empty() || name.is_empty() {
            continue;
        }
        let old = sqlx::query(
            "SELECT id,project_id FROM github_repositories WHERE user_id=$1 AND github_id=$2",
        )
        .bind(user)
        .bind(github_id)
        .fetch_optional(&s.pool)
        .await?;
        let project_id = if let Some(r) = &old {
            use sqlx::Row;
            r.try_get::<Option<Uuid>, _>("project_id")?
        } else {
            None
        }
        .unwrap_or_else(Uuid::nil);
        let project_id = if project_id == Uuid::nil() {
            sqlx::query_scalar::<_, Uuid>(
                "INSERT INTO projects(user_id,name,description) VALUES($1,$2,$3) RETURNING id",
            )
            .bind(user)
            .bind(name)
            .bind(repo.get("description").and_then(Value::as_str))
            .fetch_one(&s.pool)
            .await?
        } else {
            project_id
        };
        let visibility = if repo.get("private").and_then(Value::as_bool) == Some(true) {
            "private"
        } else {
            "public"
        };
        let topics = repo
            .get("topics")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default()
            .into_iter()
            .filter_map(|v| v.as_str().map(str::to_owned))
            .collect::<Vec<_>>();
        let repository_url = valid_github_url(repo.get("html_url").and_then(Value::as_str))
            .unwrap_or_else(|| "https://github.com".to_string());
        let repo_id=sqlx::query_scalar::<_,Uuid>("INSERT INTO github_repositories(user_id,project_id,github_id,owner,name,full_name,description,visibility,default_branch,primary_language,topics,html_url,created_at_provider,updated_at_provider,pushed_at,open_issues_count,last_synced_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,now()) ON CONFLICT(user_id,github_id) DO UPDATE SET project_id=COALESCE(github_repositories.project_id,EXCLUDED.project_id),owner=EXCLUDED.owner,name=EXCLUDED.name,full_name=EXCLUDED.full_name,description=EXCLUDED.description,visibility=EXCLUDED.visibility,default_branch=EXCLUDED.default_branch,primary_language=EXCLUDED.primary_language,topics=EXCLUDED.topics,html_url=EXCLUDED.html_url,created_at_provider=EXCLUDED.created_at_provider,updated_at_provider=EXCLUDED.updated_at_provider,pushed_at=EXCLUDED.pushed_at,open_issues_count=EXCLUDED.open_issues_count,last_synced_at=now(),updated_at=now() RETURNING id")
            .bind(user).bind(project_id).bind(github_id).bind(owner).bind(name).bind(full_name).bind(repo.get("description").and_then(Value::as_str)).bind(visibility)
            .bind(repo.get("default_branch").and_then(Value::as_str)).bind(repo.get("language").and_then(Value::as_str)).bind(topics)
            .bind(repository_url).bind(parse_dt(repo.get("created_at"))).bind(parse_dt(repo.get("updated_at"))).bind(parse_dt(repo.get("pushed_at"))).bind(repo.get("open_issues_count").and_then(Value::as_i64).unwrap_or(0) as i32).fetch_one(&s.pool).await?;
        if old.is_some() {
            report.updated += 1
        } else {
            report.imported += 1
        }
        let last=sqlx::query_scalar::<_,Option<String>>("SELECT cursor->>'github_since' FROM integration_settings WHERE user_id=$1 AND provider='github'").bind(user).fetch_optional(&s.pool).await?.flatten().and_then(|v|DateTime::parse_from_rfc3339(&v).ok().map(|dt|dt.with_timezone(&Utc))).map(|dt|dt-chrono::Duration::days(2));
        let mut commits_url =
            format!("https://api.github.com/repos/{full_name}/commits?per_page=30");
        if let Some(last) = last {
            commits_url.push_str("&since=");
            commits_url.push_str(
                &url::form_urlencoded::byte_serialize(last.to_rfc3339().as_bytes())
                    .collect::<String>(),
            );
        }
        let commits = provider_json(
            s.http
                .get(commits_url)
                .bearer_auth(token)
                .header("Accept", "application/vnd.github+json")
                .header("X-GitHub-Api-Version", "2022-11-28"),
        )
        .await?;
        for c in commits.as_array().into_iter().flatten() {
            let sha = c.get("sha").and_then(Value::as_str).unwrap_or("");
            let message = c
                .pointer("/commit/message")
                .and_then(Value::as_str)
                .unwrap_or("");
            let at = parse_dt(c.pointer("/commit/committer/date")).unwrap_or_else(Utc::now);
            if sha.is_empty() || message.is_empty() {
                continue;
            }
            let commit_url = valid_github_url(c.get("html_url").and_then(Value::as_str))
                .unwrap_or_else(|| "https://github.com".to_string());
            let inserted=sqlx::query("INSERT INTO commits(user_id,repository_id,sha,message,author_name,author_email,committed_at,html_url) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(repository_id,sha) DO NOTHING")
                .bind(user).bind(repo_id).bind(sha).bind(message).bind(c.pointer("/commit/author/name").and_then(Value::as_str)).bind(c.pointer("/commit/author/email").and_then(Value::as_str)).bind(at).bind(commit_url).execute(&s.pool).await?;
            if inserted.rows_affected() > 0 {
                report.activities += 1;
                let _=sqlx::query("INSERT INTO activities(user_id,project_id,source,activity_type,title,metadata,occurred_at,external_url,dedupe_key) VALUES($1,$2,'github','commit',$3,jsonb_build_object('sha',$4,'repository',$5),$6,$7,$8) ON CONFLICT(user_id,dedupe_key) DO NOTHING").bind(user).bind(project_id).bind(message.lines().next().unwrap_or("Commit")).bind(sha).bind(full_name).bind(at).bind(valid_github_url(c.get("html_url").and_then(Value::as_str))).bind(format!("github:commit:{sha}")).execute(&s.pool).await?;
            }
        }
        let issues_url = format!(
            "https://api.github.com/repos/{full_name}/issues?state=all&per_page=20&sort=updated&direction=desc"
        );
        if let Ok(issues) = provider_json(
            s.http
                .get(issues_url)
                .bearer_auth(token)
                .header("Accept", "application/vnd.github+json"),
        )
        .await
        {
            for issue in issues.as_array().into_iter().flatten() {
                let Some(number) = issue.get("number").and_then(Value::as_i64) else {
                    continue;
                };
                let is_pr = issue.get("pull_request").is_some();
                let ty = if is_pr { "pull_request" } else { "issue" };
                let title = issue.get("title").and_then(Value::as_str).unwrap_or(ty);
                let at = parse_dt(issue.get("updated_at")).unwrap_or_else(Utc::now);
                let key = format!("github:{ty}:{full_name}:{number}");
                let added=sqlx::query("INSERT INTO activities(user_id,project_id,source,activity_type,title,metadata,occurred_at,external_url,dedupe_key) VALUES($1,$2,'github',$3,$4,jsonb_build_object('number',$5,'state',$6,'repository',$7),$8,$9,$10) ON CONFLICT(user_id,dedupe_key) DO UPDATE SET title=EXCLUDED.title,metadata=EXCLUDED.metadata,occurred_at=EXCLUDED.occurred_at").bind(user).bind(project_id).bind(ty).bind(title).bind(number).bind(issue.get("state").and_then(Value::as_str).unwrap_or("unknown")).bind(full_name).bind(at).bind(valid_github_url(issue.get("html_url").and_then(Value::as_str))).bind(key).execute(&s.pool).await?;
                report.activities += added.rows_affected() as usize;
            }
        }
    }
    Ok(report)
}

async fn sync_vercel(
    State(s): State<AppState>,
    axum::Extension(u): axum::Extension<AuthUser>,
) -> Result<Json<Value>, ApiError> {
    let (token, team_id) = provider_credentials(&s, u.id, "vercel").await?;
    begin_sync(&s, u.id, "vercel").await?;
    let result = sync_vercel_inner(&s, u.id, &token, team_id.as_deref()).await;
    finish_sync(&s, u.id, "vercel", &result).await;
    result.map(|report| Json(json!({"data":{"sync":report,"status":"succeeded"}})))
}
async fn sync_vercel_inner(
    s: &AppState,
    user: Uuid,
    token: &str,
    team_id: Option<&str>,
) -> Result<SyncReport, ApiError> {
    let mut url = "https://api.vercel.com/v9/projects?limit=100".to_string();
    if let Some(team) = team_id {
        url.push_str("&teamId=");
        url.push_str(&url::form_urlencoded::byte_serialize(team.as_bytes()).collect::<String>());
    }
    let body = provider_json(s.http.get(url).bearer_auth(token)).await?;
    let projects = body
        .get("projects")
        .and_then(Value::as_array)
        .ok_or_else(|| ApiError::Provider("Unexpected Vercel response".into()))?;
    let mut report = SyncReport {
        provider: "vercel",
        imported: 0,
        updated: 0,
        activities: 0,
    };
    for p in projects {
        let Some(pid) = p.get("id").and_then(Value::as_str) else {
            continue;
        };
        let name = p.get("name").and_then(Value::as_str).unwrap_or("");
        let git_repo = p
            .pointer("/link/repo/name")
            .and_then(Value::as_str)
            .map(str::to_owned);
        let repo_owner = p.pointer("/link/repo/org").and_then(Value::as_str);
        let project_id = if let Some(repo) = &git_repo {
            let full = if let Some(owner) = repo_owner {
                format!("{owner}/{repo}")
            } else {
                repo.clone()
            };
            sqlx::query_scalar::<_,Option<Uuid>>("SELECT project_id FROM github_repositories WHERE user_id=$1 AND (full_name=$2 OR name=$3) ORDER BY (full_name=$2) DESC LIMIT 1").bind(user).bind(&full).bind(repo).fetch_optional(&s.pool).await?.flatten()
        } else {
            None
        };
        let old = sqlx::query_scalar::<_, Uuid>(
            "SELECT id FROM vercel_projects WHERE user_id=$1 AND provider_project_id=$2",
        )
        .bind(user)
        .bind(pid)
        .fetch_optional(&s.pool)
        .await?;
        let production_domain = p
            .pointer("/targets/production/alias/0")
            .and_then(Value::as_str)
            .and_then(valid_vercel_domain);
        let internal=sqlx::query_scalar::<_,Uuid>("INSERT INTO vercel_projects(user_id,project_id,provider_project_id,name,framework,git_repo,production_domain,last_synced_at) VALUES($1,$2,$3,$4,$5,$6,$7,now()) ON CONFLICT(user_id,provider_project_id) DO UPDATE SET project_id=COALESCE(EXCLUDED.project_id,vercel_projects.project_id),name=EXCLUDED.name,framework=EXCLUDED.framework,git_repo=EXCLUDED.git_repo,production_domain=EXCLUDED.production_domain,last_synced_at=now(),updated_at=now() RETURNING id").bind(user).bind(project_id).bind(pid).bind(name).bind(p.get("framework").and_then(Value::as_str)).bind(&git_repo).bind(production_domain).fetch_one(&s.pool).await?;
        if old.is_some() {
            report.updated += 1
        } else {
            report.imported += 1
        }
        let mut dep_url = format!(
            "https://api.vercel.com/v6/deployments?projectId={}&limit=30",
            url::form_urlencoded::byte_serialize(pid.as_bytes()).collect::<String>()
        );
        if let Some(team) = team_id {
            dep_url.push_str("&teamId=");
            dep_url.push_str(
                &url::form_urlencoded::byte_serialize(team.as_bytes()).collect::<String>(),
            );
        }
        let deps = provider_json(s.http.get(dep_url).bearer_auth(token)).await?;
        for d in deps
            .get("deployments")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
        {
            let Some(did) = d.get("uid").and_then(Value::as_str) else {
                continue;
            };
            let state = match d
                .get("state")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_uppercase()
                .as_str()
            {
                "READY" => "READY",
                "BUILDING" => "BUILDING",
                "ERROR" => "ERROR",
                "CANCELED" => "CANCELED",
                "QUEUED" => "QUEUED",
                "INITIALIZING" => "INITIALIZING",
                _ => "UNKNOWN",
            };
            let at = d
                .get("createdAt")
                .and_then(Value::as_i64)
                .map(|ms| DateTime::from_timestamp_millis(ms).unwrap_or_else(Utc::now))
                .unwrap_or_else(Utc::now);
            let domain = d.get("url").and_then(Value::as_str).map(|v| {
                if v.starts_with("https://") {
                    v.to_string()
                } else {
                    format!("https://{v}")
                }
            });
            let external = domain
                .as_deref()
                .and_then(|value| valid_vercel_url(Some(value)));
            let previous = sqlx::query_scalar::<_, String>(
                "SELECT state FROM deployments WHERE user_id=$1 AND provider_deployment_id=$2",
            )
            .bind(user)
            .bind(did)
            .fetch_optional(&s.pool)
            .await?;
            sqlx::query("INSERT INTO deployments(user_id,vercel_project_id,provider_deployment_id,state,target,url,source,commit_sha,commit_message,error_message,created_at_provider,ready_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT(user_id,provider_deployment_id) DO UPDATE SET state=EXCLUDED.state,target=EXCLUDED.target,url=EXCLUDED.url,source=EXCLUDED.source,commit_sha=EXCLUDED.commit_sha,commit_message=EXCLUDED.commit_message,error_message=EXCLUDED.error_message,ready_at=EXCLUDED.ready_at").bind(user).bind(internal).bind(did).bind(state).bind(d.get("target").and_then(Value::as_str)).bind(external.as_deref()).bind(d.pointer("/meta/githubCommitRef").and_then(Value::as_str)).bind(d.pointer("/meta/githubCommitSha").and_then(Value::as_str)).bind(d.pointer("/meta/githubCommitMessage").and_then(Value::as_str)).bind(d.get("errorMessage").and_then(Value::as_str)).bind(at).bind(if state=="READY"{Some(at)}else{None}).execute(&s.pool).await?;
            if previous.as_deref() != Some(state) {
                let key = format!("vercel:{did}:{state}");
                sqlx::query("INSERT INTO activities(user_id,project_id,source,activity_type,title,metadata,occurred_at,external_url,dedupe_key) VALUES($1,$2,'vercel','deployment',$3,jsonb_build_object('state',$4,'deploymentId',$5),$6,$7,$8) ON CONFLICT(user_id,dedupe_key) DO NOTHING").bind(user).bind(project_id).bind(format!("Deployment {state}: {name}")).bind(state).bind(did).bind(at).bind(external).bind(key).execute(&s.pool).await?;
                report.activities += 1;
            }
        }
    }
    Ok(report)
}

async fn provider_json(request: reqwest::RequestBuilder) -> Result<Value, ApiError> {
    let response = request
        .send()
        .await
        .map_err(|e| ApiError::Provider(e.to_string()))?;
    if response.status() == reqwest::StatusCode::FORBIDDEN
        && let Some(rem) = response
            .headers()
            .get("x-ratelimit-remaining")
            .and_then(|v| v.to_str().ok())
        && rem == "0"
    {
        return Err(ApiError::Provider("Provider rate limit exceeded".into()));
    }
    if !response.status().is_success() {
        return Err(ApiError::Provider(format!(
            "Provider returned status {}",
            response.status().as_u16()
        )));
    }
    response
        .json()
        .await
        .map_err(|e| ApiError::Provider(e.to_string()))
}
fn parse_dt(value: Option<&Value>) -> Option<DateTime<Utc>> {
    value.and_then(|v| serde_json::from_value(v.clone()).ok())
}
fn valid_github_url(value: Option<&str>) -> Option<String> {
    let u = url::Url::parse(value?).ok()?;
    if u.scheme() == "https"
        && u.host_str() == Some("github.com")
        && u.username().is_empty()
        && u.password().is_none()
    {
        Some(u.to_string())
    } else {
        None
    }
}
fn valid_vercel_url(value: Option<&str>) -> Option<String> {
    let u = url::Url::parse(value?).ok()?;
    let host = u.host_str()?;
    if u.scheme() == "https"
        && host.ends_with(".vercel.app")
        && u.username().is_empty()
        && u.password().is_none()
    {
        Some(u.to_string())
    } else {
        None
    }
}
fn valid_vercel_domain(value: &str) -> Option<String> {
    let normalized = if value.starts_with("https://") {
        value.to_string()
    } else {
        format!("https://{value}")
    };
    let url = valid_vercel_url(Some(&normalized))?;
    url::Url::parse(&url).ok()?.host_str().map(str::to_owned)
}

async fn begin_sync(s: &AppState, user: Uuid, provider: &str) -> Result<Uuid, ApiError> {
    let id = Uuid::new_v4();
    let mut tx = s.pool.begin().await?;
    let r=sqlx::query("INSERT INTO sync_jobs(id,user_id,provider,status) VALUES($1,$2,$3,'running') ON CONFLICT DO NOTHING").bind(id).bind(user).bind(provider).execute(&mut *tx).await?;
    if r.rows_affected() == 0 {
        tx.rollback().await?;
        return Err(ApiError::Validation(
            "A synchronization for this provider is already running".into(),
        ));
    }
    sqlx::query("INSERT INTO integration_settings(user_id,provider,status) VALUES($1,$2,'syncing') ON CONFLICT(user_id,provider) DO UPDATE SET status='syncing',last_error=NULL,updated_at=now()").bind(user).bind(provider).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(id)
}
async fn finish_sync<T>(s: &AppState, user: Uuid, provider: &str, result: &Result<T, ApiError>) {
    let (status, error) = if result.is_ok() {
        ("succeeded", None)
    } else {
        ("failed", Some("Synchronization failed"))
    };
    let _=sqlx::query("UPDATE sync_jobs SET status=$2,finished_at=now(),error_message=$3 WHERE user_id=$1 AND provider=$4 AND status='running'").bind(user).bind(status).bind(error).bind(provider).execute(&s.pool).await;
    let _=sqlx::query("INSERT INTO integration_settings(user_id,provider,status,last_sync_at,last_error,cursor) VALUES($1,$2,$3,CASE WHEN $3='succeeded' THEN now() ELSE NULL END,$4,CASE WHEN $3='succeeded' AND $2='github' THEN jsonb_build_object('github_since',now()) ELSE '{}'::jsonb END) ON CONFLICT(user_id,provider) DO UPDATE SET status=EXCLUDED.status,last_sync_at=CASE WHEN EXCLUDED.status='succeeded' THEN now() ELSE integration_settings.last_sync_at END,last_error=EXCLUDED.last_error,cursor=CASE WHEN EXCLUDED.status='succeeded' AND $2='github' THEN jsonb_build_object('github_since',now()) ELSE integration_settings.cursor END,updated_at=now()").bind(user).bind(provider).bind(status).bind(error).execute(&s.pool).await;
}
async fn cron_sync(
    State(s): State<AppState>,
    request: axum::http::Request<axum::body::Body>,
) -> Result<Json<Value>, ApiError> {
    use subtle::ConstantTimeEq;
    let got = request
        .headers()
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .unwrap_or("");
    if got.as_bytes().ct_eq(&s.config.cron_secret).unwrap_u8() != 1 {
        return Err(ApiError::Unauthorized);
    }
    let users = sqlx::query_scalar::<_, Uuid>("SELECT id FROM users")
        .fetch_all(&s.pool)
        .await?;
    let mut reports = Vec::new();
    for user in users {
        if let Ok((token, _)) = provider_credentials(&s, user, "github").await
            && begin_sync(&s, user, "github").await.is_ok()
        {
            let result = sync_github_inner(&s, user, &token).await;
            finish_sync(&s, user, "github", &result).await;
            reports.push(json!({"user_id":user,"provider":"github","status":if result.is_ok(){"succeeded"}else{"failed"}}));
        }
        if let Ok((token, team_id)) = provider_credentials(&s, user, "vercel").await
            && begin_sync(&s, user, "vercel").await.is_ok()
        {
            let result = sync_vercel_inner(&s, user, &token, team_id.as_deref()).await;
            finish_sync(&s, user, "vercel", &result).await;
            reports.push(json!({"user_id":user,"provider":"vercel","status":if result.is_ok(){"succeeded"}else{"failed"}}));
        }
    }
    Ok(Json(json!({"data":{"jobs":reports}})))
}

#[cfg(test)]
mod security_tests {
    use super::*;

    #[test]
    fn external_provider_urls_reject_non_https_and_foreign_hosts() {
        assert!(valid_github_url(Some("https://github.com/acme/repo/commit/abc")).is_some());
        assert!(valid_github_url(Some("http://github.com/acme/repo")).is_none());
        assert!(valid_github_url(Some("https://github.com.attacker.example/acme/repo")).is_none());
        assert!(valid_vercel_url(Some("https://preview-123.vercel.app")).is_some());
        assert!(valid_vercel_url(Some("https://preview.vercel.app.attacker.example")).is_none());
        assert!(valid_vercel_url(Some("javascript:alert(1)")).is_none());
    }

    #[test]
    fn note_type_validation_rejects_unknown_values() {
        use validator::Validate;
        let accepted = NoteInput {
            title: "Decision".into(),
            content: "Use PostgreSQL".into(),
            note_type: "decision".into(),
        };
        let rejected = NoteInput {
            title: "Bad".into(),
            content: "text".into(),
            note_type: "script".into(),
        };
        assert!(accepted.validate().is_ok());
        assert!(rejected.validate().is_err());
    }
}
