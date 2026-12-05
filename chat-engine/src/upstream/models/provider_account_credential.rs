use crate::inference::protocols::converters::upstream_auth_headers;
use crate::snapshot::models::snapshot::AuthStyle;

#[derive(Clone)]
pub(crate) struct ProviderAccountCredential {
    pub(crate) secret: String,
    pub(crate) identity_headers: Vec<(String, String)>,
    pub(crate) prompt_cache_key_header_names: Vec<String>,
}

impl ProviderAccountCredential {
    pub(crate) fn api_key(key: String) -> Self {
        Self {
            secret: key,
            identity_headers: Vec::new(),
            prompt_cache_key_header_names: Vec::new(),
        }
    }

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
