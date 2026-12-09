#[cfg(windows)]
use keyring::{Entry, Error as KeyringError};

#[cfg(any(windows, target_os = "android"))]
pub(crate) const SERVICE_NAME: &str = "Noesis AI Provider";
#[cfg(any(windows, target_os = "android"))]
const MAX_CREDENTIAL_BYTES: usize = 2_500;

#[cfg(any(windows, target_os = "android"))]
fn validate_key(key: &str) -> Result<(), String> {
    let valid_key = matches!(key, "gemini-api-key" | "opencode-password")
        || key
            .strip_prefix("openai-api-key-")
            .map(|preset| {
                matches!(
                    preset,
                    "openai"
                        | "openrouter"
                        | "groq"
                        | "deepseek"
                        | "ollama"
                        | "lmstudio"
                        | "foundry"
                        | "custom"
                )
            })
            .unwrap_or(false);
    if valid_key {
        Ok(())
    } else {
        Err("Unsupported AI credential identifier.".to_string())
    }
}

#[cfg(windows)]
fn credential_entry(key: &str) -> Result<Entry, String> {
    validate_key(key)?;
    Entry::new(SERVICE_NAME, key)
        .map_err(|error| format!("Could not access Windows Credential Manager: {error}"))
}

#[tauri::command]
pub fn get_ai_credential(app: tauri::AppHandle, key: String) -> Result<Option<String>, String> {
    #[cfg(windows)]
    {
        let _ = app;
        let entry = credential_entry(&key)?;
        match entry.get_password() {
            Ok(secret) => Ok(Some(secret)),
            Err(KeyringError::NoEntry) => Ok(None),
            Err(error) => Err(format!(
                "Could not read the saved AI credential from Windows Credential Manager: {error}"
            )),
        }
    }
    #[cfg(target_os = "android")]
    {
        use tauri_plugin_keyring_store::KeyringExt;

        validate_key(&key)?;
        app.keyring().store.get_password(&key).map_err(|error| {
            format!("Could not read the saved AI credential from Android Keystore: {error}")
        })
    }
    #[cfg(not(any(windows, target_os = "android")))]
    {
        let _ = (app, key);
        Err(
            "Secure AI credential storage is currently supported on Windows and Android only."
                .to_string(),
        )
    }
}

#[tauri::command]
pub fn set_ai_credential(app: tauri::AppHandle, key: String, secret: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        let _ = app;
        let entry = credential_entry(&key)?;
        if secret.is_empty() {
            return match entry.delete_credential() {
                Ok(()) | Err(KeyringError::NoEntry) => Ok(()),
                Err(error) => Err(format!(
                    "Could not remove the saved AI credential from Windows Credential Manager: {error}"
                )),
            };
        }
        if secret.len() > MAX_CREDENTIAL_BYTES {
            return Err(
                "The AI credential is too large for Windows Credential Manager.".to_string(),
            );
        }
        entry.set_password(&secret).map_err(|error| {
            format!("Could not save the AI credential to Windows Credential Manager: {error}")
        })
    }
    #[cfg(target_os = "android")]
    {
        use tauri_plugin_keyring_store::KeyringExt;

        validate_key(&key)?;
        if secret.len() > MAX_CREDENTIAL_BYTES {
            return Err("The AI credential is too large for secure storage.".to_string());
        }
        let store = &app.keyring().store;
        if secret.is_empty() {
            store.delete(&key).map_err(|error| {
                format!("Could not remove the saved AI credential from Android Keystore: {error}")
            })
        } else {
            store.set_password(&key, &secret).map_err(|error| {
                format!("Could not save the AI credential to Android Keystore: {error}")
            })
        }
    }
    #[cfg(not(any(windows, target_os = "android")))]
    {
        let _ = (app, key, secret);
        Err(
            "Secure AI credential storage is currently supported on Windows and Android only."
                .to_string(),
        )
    }
}
