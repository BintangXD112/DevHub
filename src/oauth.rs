use super::*;
use axum::{http::HeaderMap, response::Redirect};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;

const SESSION_AGE: i64 = 7 * 24 * 3600;

struct Settings {
    origin: String,
    client_id: String,
    client_secret: String,
    secure: bool,
}

impl Settings {
    fn load() -> Result<Self, ApiError> {
        let missing = || ApiError::NotConfigured("GitHub OAuth");
        let origin = std::env::var("APP_URL").map_err(|_| missing())?;
        let url = url::Url::parse(&origin).map_err(|_| missing())?;
        let secure = url.scheme() == "https";
        if url.origin().ascii_serialization() != origin
            || !(secure
                || std::env::var_os("VERCEL").is_none()
                    && url.scheme() == "http"
                    && url.host_str() == Some("localhost"))
        {
            return Err(missing());
        }
        Ok(Self {
            origin,
            secure,
            client_id: std::env::var("GITHUB_CLIENT_ID").map_err(|_| missing())?,
            client_secret: std::env::var("GITHUB_CLIENT_SECRET").map_err(|_| missing())?,
        })
    }

    fn callback(&self) -> String {
        format!("{}/api/v1/auth/github/callback", self.origin)
    }

    fn cookie_name(&self, name: &str) -> String {
        let prefix = if self.secure { "__Host-" } else { "" };
        format!("{prefix}devhub_{name}")
    }

    fn set_cookie(&self, response: &mut Response, name: &str, value: &str, max_age: i64) {
        let name = self.cookie_name(name);
        let secure = if self.secure { "; Secure" } else { "" };
        let cookie =
            format!("{name}={value}; Path=/; Max-Age={max_age}; HttpOnly; SameSite=Lax{secure}");
        if let Ok(value) = HeaderValue::from_str(&cookie) {
            response.headers_mut().append(header::SET_COOKIE, value);
        }
    }
}

fn cookie<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|value| value.to_str().ok())
        .flat_map(|value| value.split(';'))
        .filter_map(|pair| pair.trim().split_once('='))
        .find_map(|(key, value)| (key == name).then_some(value))
}

fn random_token() -> String {
    format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple())
}

pub(super) async fn start() -> Result<Response, ApiError> {
    let settings = Settings::load()?;
    let state = random_token();
    let verifier = random_token();
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    let mut url =
        url::Url::parse("https://github.com/login/oauth/authorize").map_err(anyhow::Error::from)?;
    url.query_pairs_mut()
        .append_pair("client_id", &settings.client_id)
        .append_pair("redirect_uri", &settings.callback())
        .append_pair("scope", "repo")
        .append_pair("state", &state)
        .append_pair("code_challenge", &challenge)
        .append_pair("code_challenge_method", "S256");
    let mut response = Redirect::to(url.as_str()).into_response();
    settings.set_cookie(&mut response, "oauth", &format!("{state}.{verifier}"), 600);
    Ok(response)
}

#[derive(Deserialize)]
pub(super) struct Callback {
    code: Option<String>,
    state: Option<String>,
}

pub(super) async fn callback(
    State(app): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<Callback>,
) -> Result<Response, ApiError> {
    let settings = Settings::load()?;
    let result = complete(&app, &settings, &headers, query).await;
    let path = if result.is_ok() {
        "/settings"
    } else {
        "/sign-in?error=github"
    };
    let mut response = Redirect::to(&format!("{}{path}", settings.origin)).into_response();
    settings.set_cookie(&mut response, "oauth", "", 0);
    if let Ok(token) = result {
        settings.set_cookie(&mut response, "session", &token, SESSION_AGE);
    }
    Ok(response)
}

async fn complete(
    app: &AppState,
    settings: &Settings,
    headers: &HeaderMap,
    query: Callback,
) -> Result<String, ApiError> {
    let (expected, verifier) = cookie(headers, &settings.cookie_name("oauth"))
        .and_then(|value| value.split_once('.'))
        .ok_or(ApiError::Unauthorized)?;
    let state = query.state.ok_or(ApiError::Unauthorized)?;
    if !bool::from(expected.as_bytes().ct_eq(state.as_bytes())) {
        return Err(ApiError::Unauthorized);
    }
    let code = query.code.ok_or(ApiError::Unauthorized)?;
    let response = provider_json(
        app.http
            .post("https://github.com/login/oauth/access_token")
            .header(header::ACCEPT, "application/json")
            .form(&[
                ("client_id", settings.client_id.as_str()),
                ("client_secret", settings.client_secret.as_str()),
                ("code", code.as_str()),
                ("redirect_uri", settings.callback().as_str()),
                ("code_verifier", verifier),
            ]),
    )
    .await?;
    let token = response["access_token"]
        .as_str()
        .ok_or(ApiError::Unauthorized)?;
    let profile = provider_json(
        app.http
            .get("https://api.github.com/user")
            .header(header::ACCEPT, "application/vnd.github+json")
            .bearer_auth(token),
    )
    .await?;
    let github_id = profile["id"].as_i64().ok_or(ApiError::Unauthorized)?;
    let name = profile["name"]
        .as_str()
        .or_else(|| profile["login"].as_str());
    let encrypted = encrypt_token(app, token.as_bytes())?;
    let mut tx = app.pool.begin().await?;
    let user = sqlx::query_scalar::<_, Uuid>(
        "INSERT INTO users(id,github_user_id,display_name) VALUES($1,$2,$3)
         ON CONFLICT(github_user_id) DO UPDATE SET display_name=EXCLUDED.display_name,updated_at=now()
         RETURNING id",
    ).bind(Uuid::new_v4()).bind(github_id).bind(name).fetch_one(&mut *tx).await?;
    sqlx::query(
        "INSERT INTO integration_settings(user_id,provider,status,access_token_ciphertext)
         VALUES($1,'github','configured',$2) ON CONFLICT(user_id,provider) DO UPDATE
         SET access_token_ciphertext=EXCLUDED.access_token_ciphertext,
             status=CASE WHEN integration_settings.status='syncing' THEN 'syncing' ELSE 'configured' END,
             last_error=NULL,updated_at=now()",
    ).bind(user).bind(encrypted).execute(&mut *tx).await?;
    sqlx::query("DELETE FROM browser_sessions WHERE expires_at <= now()")
        .execute(&mut *tx)
        .await?;
    if let Some(previous) = cookie(headers, &settings.cookie_name("session")) {
        sqlx::query("DELETE FROM browser_sessions WHERE token_hash=$1")
            .bind(Sha256::digest(previous.as_bytes()).to_vec())
            .execute(&mut *tx)
            .await?;
    }
    let session = random_token();
    sqlx::query(
        "INSERT INTO browser_sessions(token_hash,user_id,expires_at)
                 VALUES($1,$2,now()+make_interval(secs => $3))",
    )
    .bind(Sha256::digest(session.as_bytes()).to_vec())
    .bind(user)
    .bind(SESSION_AGE as f64)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(session)
}

pub(super) async fn session_user(
    app: &AppState,
    headers: &HeaderMap,
) -> Result<AuthUser, ApiError> {
    let settings = Settings::load().map_err(|_| ApiError::Unauthorized)?;
    let token = cookie(headers, &settings.cookie_name("session")).ok_or(ApiError::Unauthorized)?;
    let (id, email, name) = sqlx::query_as(
        "SELECT u.id,u.email,u.display_name FROM browser_sessions s
         JOIN users u ON s.user_id=u.id WHERE s.token_hash=$1 AND s.expires_at > now()",
    )
    .bind(Sha256::digest(token.as_bytes()).to_vec())
    .fetch_optional(&app.pool)
    .await?
    .ok_or(ApiError::Unauthorized)?;
    Ok(AuthUser { id, email, name })
}

pub(super) async fn logout(
    State(app): State<AppState>,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    let settings = Settings::load()?;
    if headers
        .get(header::ORIGIN)
        .and_then(|value| value.to_str().ok())
        != Some(&settings.origin)
    {
        return Err(ApiError::Unauthorized);
    }
    if let Some(token) = cookie(&headers, &settings.cookie_name("session")) {
        sqlx::query("DELETE FROM browser_sessions WHERE token_hash=$1")
            .bind(Sha256::digest(token.as_bytes()).to_vec())
            .execute(&app.pool)
            .await?;
    }
    let mut response = StatusCode::NO_CONTENT.into_response();
    settings.set_cookie(&mut response, "session", "", 0);
    Ok(response)
}
