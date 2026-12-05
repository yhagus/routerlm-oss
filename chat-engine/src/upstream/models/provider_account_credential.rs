//! The credential one Attempt sends, the counterpart of
//! `src/upstream/models/provider-account-credential.ts`.

use crate::inference::protocols::converters::upstream_auth_headers;
use crate::snapshot::models::snapshot::AuthStyle;

/// An API key, or an OAuth Login's access token with the headers its login
/// carries. No `Debug`: it holds the secret.
#[derive(Clone)]
pub(crate) struct ProviderAccountCredential {
    pub(crate) secret: String,
    /// In the order Nest wrote them.
    pub(crate) identity_headers: Vec<(String, String)>,
    pub(crate) prompt_cache_key_header_names: Vec<String>,
}

impl ProviderAccountCredential {
    /// `apiKeyCredential`.
    pub(crate) fn api_key(key: String) -> Self {
        Self {
            secret: key,
            identity_headers: Vec::new(),
            prompt_cache_key_header_names: Vec::new(),
        }
    }

    /// The `authHeaders` of an upstream call: the login's identity headers,
    /// the prompt cache key under each of its header names, then the secret
    /// the way the Provider's auth style says. A later header wins by name.
    pub(crate) fn auth_headers(
        &self,
        auth_style: AuthStyle,
        prompt_cache_key: &str,
    ) -> Vec<(String, String)> {
        let prompt_cache_key_headers = self
            .prompt_cache_key_header_names
            .iter()
            .map(|name| (name.clone(), prompt_cache_key.to_owned()));
        self.identity_headers
            .iter()
            .cloned()
            .chain(prompt_cache_key_headers)
            .chain([upstream_auth_headers(auth_style, &self.secret)])
            .collect()
    }
}
