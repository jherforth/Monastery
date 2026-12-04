//! Remembered connection health. A Validate click used to live only in the browser tab, so a
//! reload made every connection look unvalidated. Results now go in `connection_health`, and
//! `GET /api/connections/health` hands them back.
//!
//! LLM endpoints are also checked in the background (they're the ones that come and go —
//! a model server on a homelab box gets restarted, unloaded, or slept); git forges and
//! hosting platforms keep their last manual result.

use super::*;

pub(crate) const LLM: &str = "llm";
pub(crate) const GIT: &str = "git";
pub(crate) const HOSTING: &str = "hosting";

/// Background LLM check interval unless `LLM_HEALTH_INTERVAL_SECS` says otherwise (0 = off).
const DEFAULT_LLM_INTERVAL_SECS: u64 = 300;

/// Store a check result. Best-effort: health bookkeeping never fails the request it rides on.
pub(crate) async fn record_health(db: &sqlx::SqlitePool, kind: &str, id: &str, ok: bool, message: &str) {
    let result = sqlx::query(
        "INSERT INTO connection_health (kind, id, ok, message, checked_at) VALUES (?, ?, ?, ?, ?) \
         ON CONFLICT(kind, id) DO UPDATE SET ok = excluded.ok, message = excluded.message, checked_at = excluded.checked_at",
    )
    .bind(kind)
    .bind(id)
    .bind(ok as i64)
    .bind(message)
    .bind(chrono::Utc::now().to_rfc3339())
    .execute(db)
    .await;
    if let Err(e) = result {
        tracing::warn!("Couldn't record {} health for {}: {}", kind, id, e);
    }
}

/// Drop a deleted connection's health row.
pub(crate) async fn forget_health(db: &sqlx::SqlitePool, kind: &str, id: &str) {
    let _ = sqlx::query("DELETE FROM connection_health WHERE kind = ? AND id = ?")
        .bind(kind)
        .bind(id)
        .execute(db)
        .await;
}

/// Every remembered result: `[{kind, id, ok, message, checked_at}]`.
pub async fn list_connection_health(State(state): State<AppState>) -> Result<Json<Vec<serde_json::Value>>, ApiError> {
    let rows = sqlx::query("SELECT kind, id, ok, message, checked_at FROM connection_health")
        .fetch_all(&*state.db)
        .await?;
    Ok(Json(rows.iter().map(|r| serde_json::json!({
        "kind": r.get::<String, _>(0),
        "id": r.get::<String, _>(1),
        "ok": r.get::<i64, _>(2) != 0,
        "message": r.get::<String, _>(3),
        "checked_at": r.get::<String, _>(4),
    })).collect()))
}

/// Ping one LLM endpoint (`GET <base>/models`, 10 s timeout) and remember the answer.
pub(crate) async fn check_llm(db: &sqlx::SqlitePool, config: harness_core::models::EndpointConfig) -> (bool, String) {
    let id = config.id.to_string();
    let (ok, message) = match harness_core::LLMClient::new(config).health_check().await {
        Ok(true) => (true, "Connection successful".to_string()),
        Ok(false) => (false, "Connection failed".to_string()),
        Err(e) => (false, e.to_string()),
    };
    record_health(db, LLM, &id, ok, &message).await;
    (ok, message)
}

/// Check every LLM endpoint shortly after start-up, then every interval, so the UI knows a
/// model server went down (or came back) without anyone pressing Validate.
pub fn spawn_llm_monitor(state: AppState) {
    let secs = std::env::var("LLM_HEALTH_INTERVAL_SECS")
        .ok()
        .and_then(|v| v.parse::<u64>().ok())
        .unwrap_or(DEFAULT_LLM_INTERVAL_SECS);
    if secs == 0 {
        tracing::info!("Background LLM health checks are off (LLM_HEALTH_INTERVAL_SECS=0)");
        return;
    }
    tokio::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_secs(10)).await;
        let mut tick = tokio::time::interval(std::time::Duration::from_secs(secs));
        loop {
            tick.tick().await;
            let endpoints = match load_endpoints(&state.db).await {
                Ok(e) => e,
                Err(e) => { tracing::warn!("LLM health monitor couldn't read endpoints: {}", e); continue; }
            };
            let checks = endpoints.into_iter().map(|ep| {
                let name = ep.name.clone();
                let db = state.db.clone();
                async move { (name, check_llm(&db, ep).await) }
            });
            for (name, (ok, message)) in futures::future::join_all(checks).await {
                if ok {
                    tracing::debug!("LLM endpoint {} is up", name);
                } else {
                    tracing::warn!("LLM endpoint {} is unreachable: {}", name, message);
                }
            }
        }
    });
}

async fn load_endpoints(db: &sqlx::SqlitePool) -> Result<Vec<harness_core::models::EndpointConfig>, sqlx::Error> {
    let rows = sqlx::query("SELECT id, name, base_url, api_key, is_favorite, is_local, max_tokens, temperature, created_at FROM endpoints")
        .fetch_all(db)
        .await?;
    Ok(rows.iter().filter_map(|row| {
        let id: String = row.get(0);
        Some(harness_core::models::EndpointConfig {
            id: Uuid::parse_str(&id).ok()?,
            name: row.get(1),
            base_url: row.get(2),
            api_key: row.get(3),
            is_favorite: row.get::<i64, _>(4) != 0,
            is_local: row.get::<i64, _>(5) != 0,
            max_tokens: row.get::<Option<i64>, _>(6).map(|v| v as u32),
            temperature: row.get::<Option<f64>, _>(7).map(|v| v as f32),
            created_at: chrono::DateTime::parse_from_rfc3339(&row.get::<String, _>(8))
                .map(Into::into)
                .unwrap_or_else(|_| chrono::Utc::now()),
        })
    }).collect())
}

#[cfg(test)]
mod health_tests {
    use super::*;

    #[tokio::test]
    async fn health_is_upserted_and_forgotten() {
        let path = std::env::temp_dir().join(format!("monastery-health-{}-{}.db", std::process::id(),
            std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
        let db = crate::db::init_db(&path).await.unwrap();
        record_health(&db, LLM, "a", false, "down").await;
        record_health(&db, LLM, "a", true, "Connection successful").await;
        record_health(&db, GIT, "a", true, "ok").await;
        let rows: Vec<(String, i64, String)> = sqlx::query_as("SELECT kind, ok, message FROM connection_health ORDER BY kind")
            .fetch_all(&db).await.unwrap();
        assert_eq!(rows, vec![("git".into(), 1, "ok".into()), ("llm".into(), 1, "Connection successful".into())]);
        forget_health(&db, LLM, "a").await;
        let left: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM connection_health").fetch_one(&db).await.unwrap();
        db.close().await;
        let _ = std::fs::remove_file(&path);
        assert_eq!(left, 1);
    }
}
