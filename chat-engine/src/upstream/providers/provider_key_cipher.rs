//! Decrypts Provider Account API keys, the counterpart of
//! `src/upstream/providers/provider-key-cipher.ts`: `v1.<iv>.<tag>.<ciphertext>`,
//! each part base64url, AES-256-GCM with a 12-byte IV and a 16-byte tag.

use aes_gcm::aead::{Aead as _, KeyInit as _};
use aes_gcm::{Aes256Gcm, Nonce};
use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD as BASE64URL;
use thiserror::Error;

use crate::config::schemas::env_schema::EncryptionKey;

const FORMAT_VERSION: &str = "v1";
const SEPARATOR: char = '.';
const IV_BYTES: usize = 12;

#[derive(Debug, Error)]
pub(crate) enum DecryptError {
    #[error("Not an encrypted Provider Account key")]
    NotEncryptedKey,
    #[error("The Provider Account key does not decrypt with ENCRYPTION_KEY")]
    NotDecryptable,
}

pub(crate) struct ProviderKeyCipher {
    cipher: Aes256Gcm,
}

impl ProviderKeyCipher {
    pub(crate) fn new(key: &EncryptionKey) -> Self {
        Self {
            cipher: Aes256Gcm::new(key.as_bytes().into()),
        }
    }

    pub(crate) fn decrypt(&self, encrypted_key: &str) -> Result<String, DecryptError> {
        let mut parts = encrypted_key.split(SEPARATOR);
        let (Some(FORMAT_VERSION), Some(iv), Some(tag), Some(ciphertext)) =
            (parts.next(), parts.next(), parts.next(), parts.next())
        else {
            return Err(DecryptError::NotEncryptedKey);
        };
        if iv.is_empty() || tag.is_empty() || ciphertext.is_empty() {
            return Err(DecryptError::NotEncryptedKey);
        }
        let decode = |part: &str| {
            BASE64URL
                .decode(part.trim_end_matches('='))
                .map_err(|_| DecryptError::NotDecryptable)
        };
        let iv = decode(iv)?;
        if iv.len() != IV_BYTES {
            return Err(DecryptError::NotDecryptable);
        }
        // aes-gcm expects the tag after the ciphertext.
        let mut sealed = decode(ciphertext)?;
        sealed.extend(decode(tag)?);
        let nonce = Nonce::try_from(iv.as_slice()).map_err(|_| DecryptError::NotDecryptable)?;
        let plaintext = self
            .cipher
            .decrypt(&nonce, sealed.as_slice())
            .map_err(|_| DecryptError::NotDecryptable)?;
        String::from_utf8(plaintext).map_err(|_| DecryptError::NotDecryptable)
    }
}
