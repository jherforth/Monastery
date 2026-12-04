//! Settings → Stats: usage across all projects. Counts come from the chat history tables;
//! speed comes from turn_stats, which the chat engine fills in (so it starts when that table
//! did — earlier replies were never timed).

use super::*;

/// Days of message activity returned for the activity strip.
const ACTIVITY_DAYS: i64 = 14;

pub async fn get_stats(State(state): State<AppState>) -> Result<Json<serde_json::Value>, ApiError> {
    Ok(Json(compute_stats(&state.db).await?))
}

/// Tokens per second weighted by tokens: Σdecoded ÷ Σgeneration time (an average of per-turn
/// rates would let a 5-token reply count as much as a 2,000-token one).
fn weighted_rate(decoded: i64, generation_ms: i64) -> Option<f64> {
    (generation_ms > 0 && decoded > 0).then(|| (decoded as f64 / (generation_ms as f64 / 1000.0) * 10.0).round() / 10.0)
}

pub(crate) async fn compute_stats(db: &sqlx::SqlitePool) -> Result<serde_json::Value, sqlx::Error> {
    let count = |sql: &'static str| async move {
        sqlx::query_scalar::<_, i64>(sql).fetch_one(db).await
    };
    let projects = count("SELECT COUNT(*) FROM projects").await?;
    let chats = count("SELECT COUNT(*) FROM sessions").await?;

    let (mut user, mut assistant) = (0i64, 0i64);
    for row in sqlx::query("SELECT role, COUNT(*) FROM session_messages GROUP BY role").fetch_all(db).await? {
        match row.get::<String, _>(0).as_str() {
            "user" => user = row.get(1),
            "assistant" => assistant = row.get(1),
            _ => {}
        }
    }

    let t = sqlx::query(
        "SELECT COUNT(*), COALESCE(SUM(prompt_tokens), 0), COALESCE(SUM(completion_tokens), 0), \
         COALESCE(SUM(decoded_tokens), 0), COALESCE(SUM(generation_ms), 0), AVG(first_token_ms), \
         COALESCE(MAX(speed_estimated), 0) FROM turn_stats",
    )
    .fetch_one(db)
    .await?;
    let timed_replies: i64 = t.get(0);

    let models: Vec<serde_json::Value> = sqlx::query(
        "SELECT s.model, s.endpoint_id, e.name, COUNT(*), SUM(s.prompt_tokens), SUM(s.completion_tokens), \
         SUM(s.decoded_tokens), SUM(s.generation_ms), AVG(s.first_token_ms), MAX(s.speed_estimated), MAX(s.created_at) \
         FROM turn_stats s LEFT JOIN endpoints e ON e.id = s.endpoint_id \
         GROUP BY s.model, s.endpoint_id ORDER BY COUNT(*) DESC, MAX(s.created_at) DESC",
    )
    .fetch_all(db)
    .await?
    .iter()
    .map(|r| json_model(r))
    .collect();

    // Messages you sent per day (UTC), oldest first, with empty days filled in.
    let today = chrono::Utc::now().date_naive();
    let since = today - chrono::Duration::days(ACTIVITY_DAYS - 1);
    let mut per_day = std::collections::HashMap::new();
    for row in sqlx::query(
        "SELECT substr(created_at, 1, 10) AS day, COUNT(*) FROM session_messages \
         WHERE role = 'user' AND created_at >= ? GROUP BY day",
    )
    .bind(since.to_string())
    .fetch_all(db)
    .await?
    {
        per_day.insert(row.get::<String, _>(0), row.get::<i64, _>(1));
    }
    let activity: Vec<serde_json::Value> = (0..ACTIVITY_DAYS)
        .map(|i| {
            let day = (since + chrono::Duration::days(i)).to_string();
            let n = per_day.get(&day).copied().unwrap_or(0);
            serde_json::json!({ "day": day, "messages": n })
        })
        .collect();

    Ok(serde_json::json!({
        "totals": {
            "projects": projects,
            "chats": chats,
            "messages": { "user": user, "assistant": assistant, "total": user + assistant },
            "timed_replies": timed_replies,
            "prompt_tokens": t.get::<i64, _>(1),
            "completion_tokens": t.get::<i64, _>(2),
        },
        "speed": {
            "tokens_per_second": weighted_rate(t.get(3), t.get(4)),
            "first_token_ms": t.get::<Option<f64>, _>(5).map(|v| v.round() as i64),
            "estimated": t.get::<i64, _>(6) != 0,
        },
        "models": models,
        "activity": activity,
    }))
}

fn json_model(r: &sqlx::sqlite::SqliteRow) -> serde_json::Value {
    serde_json::json!({
        "model": r.get::<String, _>(0),
        "endpoint_id": r.get::<Option<String>, _>(1),
        // A deleted endpoint leaves its history; the UI labels it as removed.
        "endpoint_name": r.get::<Option<String>, _>(2),
        "replies": r.get::<i64, _>(3),
        "prompt_tokens": r.get::<i64, _>(4),
        "completion_tokens": r.get::<i64, _>(5),
        "tokens_per_second": weighted_rate(r.get(6), r.get(7)),
        "first_token_ms": r.get::<Option<f64>, _>(8).map(|v| v.round() as i64),
        "estimated": r.get::<i64, _>(9) != 0,
        "last_used": r.get::<String, _>(10),
    })
}

#[cfg(test)]
mod stats_tests {
    use super::*;

    #[tokio::test]
    async fn stats_weight_speed_by_tokens_and_group_by_model() {
        let path = std::env::temp_dir().join(format!("monastery-stats-{}-{}.db", std::process::id(),
            std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
        let db = crate::db::init_db(&path).await.unwrap();
        let now = chrono::Utc::now().to_rfc3339();
        let ep = Uuid::new_v4().to_string();
        sqlx::query("INSERT INTO endpoints (id, name, base_url, created_at) VALUES (?, 'Kindi', 'http://x', ?)")
            .bind(&ep).bind(&now).execute(&db).await.unwrap();
        sqlx::query("INSERT INTO sessions (id, title, created_at, updated_at) VALUES ('s1', 't', ?, ?)")
            .bind(&now).bind(&now).execute(&db).await.unwrap();
        for (id, role) in [("m1", "user"), ("m2", "assistant"), ("m3", "user")] {
            sqlx::query("INSERT INTO session_messages (id, session_id, role, content, created_at) VALUES (?, 's1', ?, 'x', ?)")
                .bind(id).bind(role).bind(&now).execute(&db).await.unwrap();
        }
        // bonsai: a short fast turn (10 tok in 0.5 s = 20/s) and a long slow one (390 tok in
        // 39 s = 10/s). Weighted: 400 tok / 39.5 s = 10.1 tok/s — not the 15 that averaging the
        // two rates would give.
        for (model, decoded, ms, ftt, est) in [("bonsai", 10, 500, 1000, 0), ("bonsai", 390, 39_000, 3000, 1), ("qwen", 100, 4_000, 200, 0)] {
            sqlx::query("INSERT INTO turn_stats (id, project_id, endpoint_id, model, prompt_tokens, completion_tokens, decoded_tokens, generation_ms, first_token_ms, speed_estimated, created_at) VALUES (?, 'p', ?, ?, 50, ?, ?, ?, ?, ?, ?)")
                .bind(Uuid::new_v4().to_string()).bind(&ep).bind(model).bind(decoded + 1).bind(decoded).bind(ms).bind(ftt).bind(est).bind(&now)
                .execute(&db).await.unwrap();
        }

        let s = compute_stats(&db).await.unwrap();
        db.close().await;
        let _ = std::fs::remove_file(&path);

        assert_eq!(s["totals"]["chats"], 1);
        assert_eq!(s["totals"]["messages"]["user"], 2);
        assert_eq!(s["totals"]["messages"]["total"], 3);
        assert_eq!(s["totals"]["timed_replies"], 3);
        let bonsai = &s["models"][0];
        assert_eq!(bonsai["model"], "bonsai");
        assert_eq!(bonsai["endpoint_name"], "Kindi");
        assert_eq!(bonsai["replies"], 2);
        assert_eq!(bonsai["tokens_per_second"], 10.1);
        assert_eq!(bonsai["first_token_ms"], 2000);
        assert_eq!(bonsai["estimated"], true);
        assert_eq!(s["models"][1]["tokens_per_second"], 25.0);
        assert_eq!(s["speed"]["estimated"], true);
        let activity = s["activity"].as_array().unwrap();
        assert_eq!(activity.len(), 14);
        assert_eq!(activity[13]["messages"], 2);
    }
}
