use aes_gcm::aead::{Aead as _, Generate as _, KeyInit as _};
use aes_gcm::{Aes256Gcm, Nonce};
use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD as BASE64URL;
use hkdf::Hkdf;
use hmac::{Hmac, Mac as _};
use sha2::Sha256;

use crate::config::schemas::env_schema::EncryptionKey;

const KEY_BYTES: usize = 32;
const IV_BYTES: usize = 12;
const AUTH_TAG_BYTES: usize = 16;
const LOOKUP_LABEL: &[u8] = b"routerlm:response-cache:lookup";
const CONTENT_LABEL: &[u8] = b"routerlm:response-cache:content";

pub(crate) struct ResponseCacheCipher {
    lookup_secret: [u8; KEY_BYTES],
}

impl ResponseCacheCipher {
    pub(crate) fn new(encryption_key: &EncryptionKey) -> Self {
        Self {
            lookup_secret: derived_key(encryption_key.as_bytes(), LOOKUP_LABEL, &[]),
        }
    }

    pub(crate) fn entry_id_of(&self, material: &[u8]) -> String {
        let mut hmac = Hmac::<Sha256>::new_from_slice(&self.lookup_secret)
            .expect("HMAC takes a key of any length");
        hmac.update(material);
        BASE64URL.encode(hmac.finalize().into_bytes())
    }

    pub(crate) fn seal(&self, material: &[u8], plaintext: &[u8]) -> Vec<u8> {
        let iv = Nonce::generate();
        let ciphertext_and_tag = self
            .content_cipher_of(material)
            .encrypt(&iv, plaintext)
            .expect("AES-GCM seals any plaintext under 64 GiB");
        let (ciphertext, tag) =
            ciphertext_and_tag.split_at(ciphertext_and_tag.len() - AUTH_TAG_BYTES);
        [iv.as_slice(), tag, ciphertext].concat()
    }

    pub(crate) fn open(&self, material: &[u8], sealed: &[u8]) -> Option<Vec<u8>> {
        if sealed.len() < IV_BYTES + AUTH_TAG_BYTES {
            return None;
        }
        let (iv, rest) = sealed.split_at(IV_BYTES);
        let (tag, ciphertext) = rest.split_at(AUTH_TAG_BYTES);
        let iv = Nonce::try_from(iv).ok()?;
        self.content_cipher_of(material)
            .decrypt(&iv, [ciphertext, tag].concat().as_slice())
            .ok()
    }

    fn content_cipher_of(&self, material: &[u8]) -> Aes256Gcm {
        let key = derived_key(material, CONTENT_LABEL, &self.lookup_secret);
        Aes256Gcm::new(&key.into())
    }
}

fn derived_key(input_key: &[u8], label: &[u8], salt: &[u8]) -> [u8; KEY_BYTES] {
    let mut key = [0; KEY_BYTES];
    Hkdf::<Sha256>::new(Some(salt), input_key)
        .expand(label, &mut key)
        .expect("HKDF-SHA256 expands to 32 bytes");
    key
}
