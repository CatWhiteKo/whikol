use super::EngineState;
use std::{collections::BTreeMap, io::Write, path::Path, time::Duration};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_stronghold::{kdf::KeyDerivation, stronghold::Stronghold};

const PROVIDERS: [&str; 4] = ["claude", "openai", "deepseek", "gemini"];

fn open_keys(
    dir: &Path,
    password: &str,
    edits: BTreeMap<String, Option<String>>,
    legacy: BTreeMap<String, String>,
) -> Result<BTreeMap<String, Option<String>>, String> {
    if password.is_empty()
        || edits.iter().any(|(id, key)| {
            !PROVIDERS.contains(&id.as_str())
                || key
                    .as_ref()
                    .is_some_and(|v| v.trim().is_empty() || v.len() > 8192)
        })
        || legacy.iter().any(|(id, v)| {
            !PROVIDERS.contains(&id.as_str()) || v.trim().is_empty() || v.len() > 8192
        })
    {
        return Err("invalid".into());
    }
    let path = dir.join("providers.stronghold");
    let existing = path.exists();
    if !existing && edits.is_empty() && legacy.is_empty() {
        return Err("missing".into());
    }
    let key = KeyDerivation::argon2(password, &dir.join("stronghold.salt"));
    let vault = Stronghold::new(&path, key).map_err(|_| "unlock")?;
    // 只有首次创建才初始化 client，密码错误或快照损坏时必须保留原文件。
    let client = if existing {
        vault.load_client("providers")
    } else {
        vault.create_client("providers")
    }
    .map_err(|_| "vault")?;
    let store = client.store();
    let changed = !edits.is_empty() || !legacy.is_empty();
    for (id, value) in legacy {
        if !edits.contains_key(&id) && store.get(id.as_bytes()).map_err(|_| "vault")?.is_none() {
            store
                .insert(id.into_bytes(), value.into_bytes(), None)
                .map_err(|_| "vault")?;
        }
    }
    // 空记录保留移除意图。若保存成功但引擎回执中断，下次解锁仍会重试停用。
    for (id, value) in edits {
        store
            .insert(
                id.into_bytes(),
                value.unwrap_or_default().into_bytes(),
                None,
            )
            .map_err(|_| "vault")?;
    }
    if changed {
        vault.save().map_err(|_| "vault")?;
    }
    let mut keys = BTreeMap::new();
    for id in PROVIDERS {
        if let Some(bytes) = store.get(id.as_bytes()).map_err(|_| "vault")? {
            keys.insert(
                id.to_string(),
                if bytes.is_empty() {
                    None
                } else {
                    Some(String::from_utf8(bytes).map_err(|_| "vault")?)
                },
            );
        }
    }
    Ok(keys)
}

#[tauri::command]
pub(super) async fn apply_provider_credentials(
    app: AppHandle,
    state: State<'_, EngineState>,
    password: String,
    edits: BTreeMap<String, Option<String>>,
    legacy: BTreeMap<String, String>,
) -> Result<Vec<String>, String> {
    if std::env::var("WHIKOL_DEMO_MODE").as_deref() == Ok("1") {
        return Err("demo".into());
    }
    let dir = app.path().app_local_data_dir().map_err(|_| "vault")?;
    let mut guard = state.child.lock().map_err(|_| "engine")?;
    let child = guard.as_mut().ok_or("engine")?;
    let keys = open_keys(&dir, &password, edits, legacy)?;
    child.sequence += 1;
    let id = child.sequence;
    let stdin = child.process.stdin.as_mut().ok_or("engine")?;
    let mut frame = serde_json::to_vec(&(id, &keys)).map_err(|_| "engine")?;
    frame.push(b'\n');
    stdin.write_all(&frame).map_err(|_| "engine")?;
    stdin.flush().map_err(|_| "engine")?;
    let deadline = std::time::Instant::now() + Duration::from_secs(10);
    loop {
        let (reply_id, success) = child
            .replies
            .recv_timeout(deadline.saturating_duration_since(std::time::Instant::now()))
            .map_err(|_| "engine")?;
        if reply_id == id {
            if !success {
                return Err("engine".into());
            }
            break;
        }
    }
    Ok(keys
        .into_iter()
        .filter_map(|(id, value)| value.map(|_| id))
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn snapshot_reopens_without_exposing_key_and_rejects_wrong_password() {
        let dir = std::env::temp_dir().join(format!(
            "whikol-vault-{}-{:?}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir(&dir).unwrap();
        let credential = format!("fixture-{}-credential", std::process::id());
        let updates = BTreeMap::from([("openai".into(), Some(credential.clone()))]);
        open_keys(&dir, "test-vault-password", updates, BTreeMap::new()).unwrap();
        let blob = std::fs::read(dir.join("providers.stronghold")).unwrap();
        assert!(!blob
            .windows(credential.len())
            .any(|window| window == credential.as_bytes()));
        assert!(open_keys(&dir, "incorrect", BTreeMap::new(), BTreeMap::new()).is_err());
        let old = BTreeMap::from([("openai".into(), credential)]);
        let rotated = BTreeMap::from([("openai".into(), Some("fixture-replacement".into()))]);
        let reopened = open_keys(&dir, "test-vault-password", rotated, old.clone()).unwrap();
        assert!(reopened["openai"].as_deref() == Some("fixture-replacement"));
        open_keys(
            &dir,
            "test-vault-password",
            BTreeMap::from([("openai".into(), None)]),
            old.clone(),
        )
        .unwrap();
        let reopened = open_keys(&dir, "test-vault-password", BTreeMap::new(), old).unwrap();
        assert!(reopened["openai"].is_none());
    }
}
