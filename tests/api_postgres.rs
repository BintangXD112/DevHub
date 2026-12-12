use axum::{Router, body::Body, http::Request};
use devhub_backend::{AppState, app, config::Config};
use http_body_util::BodyExt;
use jsonwebtoken::{EncodingKey, Header, encode};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tower::ServiceExt;
use uuid::Uuid;

async fn request(
    app: &Router,
    method: &str,
    path: &str,
    token: Option<&str>,
    body: Value,
    expected: u16,
) -> Value {
    let mut req = Request::builder().method(method).uri(path);
    if let Some(token) = token {
        req = req.header("authorization", format!("Bearer {token}"));
    }
    let response = app
        .clone()
        .oneshot(
            req.header("content-type", "application/json")
                .body(Body::from(body.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    let status = response.status().as_u16();
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    assert_eq!(
        status,
        expected,
        "{method} {path}: {}",
        String::from_utf8_lossy(&bytes)
    );
    serde_json::from_slice(&bytes).unwrap_or(Value::Null)
}

#[tokio::test]
#[ignore = "requires an isolated PostgreSQL database and backend environment variables"]
async fn owned_workflows_and_migrations() {
    let config = Config::from_env().unwrap();
    let state = AppState::connect(config.clone()).await.unwrap();
    let applied: i64 = sqlx::query_scalar("SELECT count(*) FROM _sqlx_migrations WHERE success")
        .fetch_one(&state.pool)
        .await
        .unwrap();
    assert_eq!(applied, 2);

    let router = app(state.clone());
    let user = Uuid::new_v4();
    let make_token = |id: Uuid, expires: i64| {
        encode(
            &Header::default(),
            &json!({
                "sub": id,
                "iss": config.jwt_issuer,
                "exp": chrono::Utc::now().timestamp() + expires,
            }),
            &EncodingKey::from_secret(&config.auth_jwt_secret),
        )
        .unwrap()
    };
    let token = make_token(user, 120);
    let other = make_token(Uuid::new_v4(), 120);
    let expired = make_token(user, -1);
    let auth = Some(token.as_str());
    request(&router, "GET", "/api/v1/me", None, Value::Null, 401).await;
    request(
        &router,
        "GET",
        "/api/v1/me",
        Some(&expired),
        Value::Null,
        401,
    )
    .await;
    request(&router, "GET", "/api/v1/me", auth, Value::Null, 200).await;
    request(
        &router,
        "GET",
        "/api/index?route=me",
        auth,
        Value::Null,
        200,
    )
    .await;
    if let Ok(origin) = std::env::var("APP_URL") {
        let token = Uuid::new_v4().to_string();
        sqlx::query("INSERT INTO browser_sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 minute')")
            .bind(Sha256::digest(token.as_bytes()).to_vec()).bind(user).execute(&state.pool).await.unwrap();
        let prefix = if origin.starts_with("https://") {
            "__Host-"
        } else {
            ""
        };
        let browser = |method, path, origin: Option<&str>| {
            let mut request = Request::builder()
                .method(method)
                .uri(path)
                .header("cookie", format!("{prefix}devhub_session={token}"));
            if let Some(origin) = origin {
                request = request.header("origin", origin);
            }
            router.clone().oneshot(request.body(Body::empty()).unwrap())
        };
        assert_eq!(
            browser("GET", "/api/v1/me", None).await.unwrap().status(),
            200
        );
        assert_eq!(
            browser("POST", "/api/v1/auth/logout", None)
                .await
                .unwrap()
                .status(),
            401
        );
        assert_eq!(
            browser("POST", "/api/v1/auth/logout", Some(&origin))
                .await
                .unwrap()
                .status(),
            204
        );
        assert_eq!(
            browser("GET", "/api/v1/me", None).await.unwrap().status(),
            401
        );
    }
    request(&router, "GET", "/api/v1/sync", auth, Value::Null, 401).await;
    request(
        &router,
        "POST",
        "/api/v1/sync/github",
        auth,
        Value::Null,
        503,
    )
    .await;
    let project = request(
        &router,
        "POST",
        "/api/v1/projects",
        auth,
        json!({"name":"Integration QA"}),
        201,
    )
    .await;
    let project_id = project["data"]["id"].as_str().unwrap();
    let project_path = format!("/api/v1/projects/{project_id}");
    request(
        &router,
        "GET",
        &project_path,
        Some(&other),
        Value::Null,
        404,
    )
    .await;
    let notes = format!("{project_path}/notes");
    let note = request(
        &router,
        "POST",
        &notes,
        auth,
        json!({"title":"QA note","content":"database","note_type":"note"}),
        201,
    )
    .await;
    let note_path = format!("/api/v1/notes/{}", note["data"]["id"].as_str().unwrap());
    let filtered_notes = format!(
        "{notes}?note_id={}&limit=1",
        note["data"]["id"].as_str().unwrap()
    );
    let selected_note = request(&router, "GET", &filtered_notes, auth, Value::Null, 200).await;
    assert_eq!(selected_note["data"][0]["id"], note["data"]["id"]);
    request(
        &router,
        "GET",
        &filtered_notes,
        Some(&other),
        Value::Null,
        404,
    )
    .await;
    request(
        &router,
        "PUT",
        &note_path,
        Some(&other),
        json!({"title":"Other","content":"database","note_type":"note"}),
        404,
    )
    .await;
    request(
        &router,
        "PUT",
        &note_path,
        auth,
        json!({"title":"QA note revised","content":"database","note_type":"note"}),
        200,
    )
    .await;

    let snippets = "/api/v1/snippets";
    let snippet = request(&router, "POST", snippets, auth,
        json!({"title":"QA code","content":"<script>inert</script>","language":"html","tags":["qa"],"project_id":project_id}), 201).await;
    let id = snippet["data"]["id"].as_str().unwrap();
    let path = format!("{snippets}/{id}");
    let flags = format!("{path}/flags");
    request(
        &router,
        "PATCH",
        &flags,
        Some(&other),
        json!({"favorite":true}),
        404,
    )
    .await;
    request(
        &router,
        "PATCH",
        &flags,
        auth,
        json!({"favorite":true,"pinned":true}),
        204,
    )
    .await;
    let filtered = request(
        &router,
        "GET",
        &format!("{snippets}?tag=qa&project_id={project_id}&favorite=true&language=html"),
        auth,
        Value::Null,
        200,
    )
    .await;
    assert_eq!(filtered["data"][0]["tags"], json!(["qa"]));
    assert_eq!(filtered["data"][0]["pinned"], true);
    request(
        &router,
        "POST",
        &format!("{path}/copy"),
        auth,
        Value::Null,
        200,
    )
    .await;
    request(
        &router,
        "PUT",
        &path,
        auth,
        json!({"title":"QA code revised","content":"text","tags":["qa"],"project_id":null}),
        200,
    )
    .await;
    let versions = request(
        &router,
        "GET",
        &format!("{path}/versions"),
        auth,
        Value::Null,
        200,
    )
    .await;
    assert_eq!(versions["data"].as_array().unwrap().len(), 2);
    request(
        &router,
        "GET",
        &format!("{path}/versions"),
        Some(&other),
        Value::Null,
        404,
    )
    .await;
    let activity = request(
        &router,
        "GET",
        "/api/v1/activity?kind=note&limit=1",
        auth,
        Value::Null,
        200,
    )
    .await;
    assert_eq!(activity["data"][0]["source"], "note");
    assert_eq!(activity["meta"]["total"], 2);
    let results = request(
        &router,
        "GET",
        "/api/v1/search?q=QA",
        auth,
        Value::Null,
        200,
    )
    .await;
    for kind in ["project", "note", "snippet"] {
        assert!(
            results["data"]
                .as_array()
                .unwrap()
                .iter()
                .any(|hit| hit["type"] == kind)
        );
    }
    let projects = request(
        &router,
        "GET",
        "/api/v1/projects?sort=name&order=asc",
        auth,
        Value::Null,
        200,
    )
    .await;
    assert!(projects["data"][0]["activity"]["score"].is_number());

    let vercel_id: Uuid = sqlx::query_scalar(
        "INSERT INTO vercel_projects(user_id,provider_project_id,name) VALUES($1,$2,'QA deployment') RETURNING id"
    ).bind(user).bind(Uuid::new_v4().to_string()).fetch_one(&state.pool).await.unwrap();
    let provider_id: String =
        sqlx::query_scalar("SELECT provider_project_id FROM vercel_projects WHERE id=$1")
            .bind(vercel_id)
            .fetch_one(&state.pool)
            .await
            .unwrap();
    request(
        &router,
        "PUT",
        &format!("{project_path}/vercel"),
        auth,
        json!({"vercel_project_id":provider_id}),
        200,
    )
    .await;
    for (name, minutes) in [("READY", 3), ("BUILDING", 2), ("ERROR", 1)] {
        sqlx::query("INSERT INTO deployments(user_id,vercel_project_id,provider_deployment_id,state,target,created_at_provider)
                     VALUES($1,$2,$3,$3,'production',now()-make_interval(mins => $4))")
            .bind(user).bind(vercel_id).bind(name).bind(minutes).execute(&state.pool).await.unwrap();
    }
    let details = request(&router, "GET", &project_path, auth, Value::Null, 200).await;
    assert_eq!(details["data"]["production_state"], "ERROR");
    let deployments = request(
        &router,
        "GET",
        &format!("{project_path}/deployments"),
        auth,
        Value::Null,
        200,
    )
    .await;
    assert_eq!(deployments["data"].as_array().unwrap().len(), 3);
    let attention = request(
        &router,
        "GET",
        "/api/index?route=deployments&attention=true",
        auth,
        Value::Null,
        200,
    )
    .await;
    assert_eq!(attention["data"].as_array().unwrap().len(), 1);
    assert_eq!(attention["data"][0]["state"], "ERROR");
    request(&router, "DELETE", &note_path, auth, Value::Null, 204).await;
    request(&router, "DELETE", &path, auth, Value::Null, 204).await;
    request(&router, "DELETE", &project_path, auth, Value::Null, 204).await;
}
