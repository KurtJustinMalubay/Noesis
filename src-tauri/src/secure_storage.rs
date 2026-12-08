#[cfg(windows)]
use keyring::{Entry, Error as KeyringError};

#[cfg(windows)]
const SERVICE_NAME: &str = "Noesis AI Provider";
#[cfg(windows)]
const MAX_CREDENTIAL_BYTES: usize = 2_500;

#[cfg(windows)]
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
pub fn get_ai_credential(key: String) -> Result<Option<String>, String> {
    #[cfg(windows)]
    {
        let entry = credential_entry(&key)?;
        match entry.get_password() {
            Ok(secret) => Ok(Some(secret)),
            Err(KeyringError::NoEntry) => Ok(None),
            Err(error) => Err(format!(
                "Could not read the saved AI credential from Windows Credential Manager: {error}"
            )),
        }
    }
    #[cfg(not(windows))]
    {
        let _ = key;
        Err("Secure AI credential storage is currently supported on Windows only.".to_string())
    }
}

#[tauri::command]
pub fn set_ai_credential(key: String, secret: String) -> Result<(), String> {
    #[cfg(windows)]
    {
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
    #[cfg(not(windows))]
    {
        let _ = (key, secret);
        Err("Secure AI credential storage is currently supported on Windows only.".to_string())
    }
}
