//! Affinity: which Provider Account of a Route's top Priority Tier a
//! Conversation stays on, the counterpart of `src/inference/models/affinity.ts`,
//! `affinity-keys.ts` and `src/inference/schemas/affinity.schema.ts`.
//!
//! The home account comes from rendezvous hashing of the binding key, so both
//! engines agree on it without Redis. Only a binding that moved away from its
//! home is read from Redis, under the same keys and value Nest writes.

use serde::{Deserialize, Serialize};
use sha2::{Digest as _, Sha256};

use crate::api_keys::models::api_key::ApiKeyPrincipal;
use crate::inference::models::internal_format::TokenUsage;
use crate::inference::models::route_selection::{
    AttemptPath, ServingAccount, serving_provider_accounts,
};

const AFFINITY_KEY_PREFIX: &str = "routerlm:affinity:";
/// `CONVERSATION_ID_LENGTH`: the fingerprint prefix shown as the
/// Conversation's id.
const CONVERSATION_ID_LENGTH: usize = 8;

/// `AffinityState`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum AffinityState {
    Home,
    Moved,
}

/// `AffinityOwner`, as stored. The engine serves API Keys only, but reads
/// Playground bindings Nest wrote.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub(crate) enum AffinityOwner {
    #[serde(rename_all = "camelCase")]
    ApiKey {
        api_key_id: String,
        customer: Option<AffinityCustomer>,
    },
    #[serde(rename_all = "camelCase")]
    Playground { user_id: String },
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AffinityCustomer {
    integration_id: String,
    customer_id: String,
}

/// `PromptCacheTotals`, as stored.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PromptCacheTotals {
    #[expect(
        dead_code,
        reason = "read only to validate the stored value as Nest does"
    )]
    input_tokens: f64,
    #[expect(
        dead_code,
        reason = "read only to validate the stored value as Nest does"
    )]
    cache_read_tokens: f64,
    #[expect(
        dead_code,
        reason = "read only to validate the stored value as Nest does"
    )]
    is_broken: bool,
}

/// `StoredAffinity`: the value at `routerlm:affinity:<binding key>`. Written
/// without `promptCache`, which the write script adds.
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct StoredAffinity {
    pub(crate) owner: AffinityOwner,
    pub(crate) upstream_model_id: String,
    pub(crate) conversation_id: Option<String>,
    pub(crate) provider_account_id: String,
    pub(crate) state: AffinityState,
    pub(crate) last_used_at: String,
    pub(crate) expires_at: String,
    #[expect(
        dead_code,
        reason = "read only to validate the stored value as Nest does"
    )]
    #[serde(default, skip_serializing)]
    prompt_cache: Option<PromptCacheTotals>,
}

impl StoredAffinity {
    pub(crate) fn new(
        binding: &AffinityBinding,
        choice: &AffinityChoice,
        last_used_at: String,
        expires_at: String,
    ) -> Self {
        Self {
            owner: binding.owner.clone(),
            upstream_model_id: binding.upstream_model_id.clone(),
            conversation_id: Some(conversation_id_of(&binding.conversation_fingerprint)),
            provider_account_id: choice.provider_account_id.clone(),
            state: choice.state,
            last_used_at,
            expires_at,
            prompt_cache: None,
        }
    }
}

/// `AffinityBinding`: what an Affinity binds, and its key.
#[derive(Clone, Debug)]
pub(crate) struct AffinityBinding {
    pub(crate) key: String,
    owner: AffinityOwner,
    upstream_model_id: String,
    conversation_fingerprint: String,
}

/// `PathAffinity`: a path's binding and the account it is bound to.
#[derive(Debug)]
pub(crate) struct PathAffinity {
    pub(crate) binding: AffinityBinding,
    /// Account ids of the top Priority Tier.
    bound_tier: Vec<String>,
    home_account_id: String,
    pub(crate) bound_account_id: String,
    bound_state: AffinityState,
}

/// `AffinityChoice`: the account and state to store after an answer.
#[derive(Clone, Debug)]
pub(crate) struct AffinityChoice {
    pub(crate) provider_account_id: String,
    pub(crate) state: AffinityState,
}

/// `PromptCacheReading`: the prompt tokens of one answer, cached ones
/// included, and how many were read from the cache.
pub(crate) struct PromptCacheReading {
    pub(crate) input_tokens: f64,
    pub(crate) cache_read_tokens: Option<f64>,
}

/// `affinityRedisKeyOf`.
pub(crate) fn affinity_redis_key_of(binding_key: &str) -> String {
    format!("{AFFINITY_KEY_PREFIX}{binding_key}")
}

/// `storedAffinityOf`: `None` for a value that is missing or not a stored
/// Affinity.
pub(crate) fn stored_affinity_of(value: Option<&str>) -> Option<StoredAffinity> {
    serde_json::from_str(value?).ok()
}

/// `conversationIdOf`.
fn conversation_id_of(conversation_fingerprint: &str) -> String {
    conversation_fingerprint
        .chars()
        .take(CONVERSATION_ID_LENGTH)
        .collect()
}

/// `promptCacheReadingOf`.
pub(crate) fn prompt_cache_reading_of(usage: Option<&TokenUsage>) -> Option<PromptCacheReading> {
    let usage = usage?;
    let input_tokens = usage.input_tokens?;
    Some(PromptCacheReading {
        input_tokens: input_tokens
            + usage.cache_read_tokens.unwrap_or(0.0)
            + usage.cache_write_tokens.unwrap_or(0.0),
        cache_read_tokens: usage.cache_read_tokens,
    })
}

/// `affinityOwnerOf` for an API Key.
pub(crate) fn affinity_owner_of(principal: &ApiKeyPrincipal) -> AffinityOwner {
    AffinityOwner::ApiKey {
        api_key_id: principal.api_key_id.clone(),
        customer: principal
            .customer
            .as_ref()
            .map(|customer| AffinityCustomer {
                integration_id: customer.integration_id.clone(),
                customer_id: customer.customer_id.clone(),
            }),
    }
}

/// `affinityBindingOf`.
pub(crate) fn affinity_binding_of(
    owner: &AffinityOwner,
    path: &AttemptPath<'_>,
    conversation_fingerprint: &str,
) -> AffinityBinding {
    let (kind, owner_id) = match owner {
        AffinityOwner::ApiKey { api_key_id, .. } => ("api-key", api_key_id),
        AffinityOwner::Playground { user_id } => ("playground", user_id),
    };
    let upstream_model_id = &path.upstream_model.id;
    AffinityBinding {
        key: format!("{kind}:{owner_id}:{upstream_model_id}:{conversation_fingerprint}"),
        owner: owner.clone(),
        upstream_model_id: upstream_model_id.clone(),
        conversation_fingerprint: conversation_fingerprint.to_owned(),
    }
}

/// `priorityTiersOf`: runs of accounts of equal priority, in order.
fn priority_tiers_of<'p>(accounts: &[ServingAccount<'p>]) -> Vec<Vec<ServingAccount<'p>>> {
    let mut tiers: Vec<Vec<ServingAccount<'p>>> = Vec::new();
    for serving in accounts {
        match tiers.last_mut() {
            Some(tier) if tier[0].account.priority == serving.account.priority => {
                tier.push(*serving);
            }
            _ => tiers.push(vec![*serving]),
        }
    }
    tiers
}

/// `hasSharedTopTier`: only then can a binding have moved.
pub(crate) fn has_shared_top_tier(path: &AttemptPath<'_>) -> bool {
    priority_tiers_of(&serving_provider_accounts(path))
        .first()
        .is_some_and(|tier| tier.len() > 1)
}

/// `pathAffinityOf`: the home account of the top tier, or the account the
/// binding moved to while it is still in that tier.
pub(crate) fn path_affinity_of(
    binding: AffinityBinding,
    path: &AttemptPath<'_>,
    moved_account_id: Option<&str>,
) -> Option<PathAffinity> {
    let tiers = priority_tiers_of(&serving_provider_accounts(path));
    let top_tier = tiers.first()?;
    let home_account = rendezvous_order(&binding.key, top_tier).first()?.account;
    let moved_account = top_tier
        .iter()
        .find(|serving| Some(serving.account.id.as_str()) == moved_account_id);
    Some(PathAffinity {
        bound_tier: top_tier
            .iter()
            .map(|serving| serving.account.id.clone())
            .collect(),
        home_account_id: home_account.id.clone(),
        bound_account_id: moved_account.map_or_else(
            || home_account.id.clone(),
            |serving| serving.account.id.clone(),
        ),
        bound_state: if moved_account.is_some() {
            AffinityState::Moved
        } else {
            AffinityState::Home
        },
        binding,
    })
}

/// `accountsInAffinityOrder`: each tier in rendezvous order with the bound
/// account first; plain priority order without an Affinity.
pub(crate) fn accounts_in_affinity_order(
    path: &AttemptPath<'_>,
    affinity: Option<&PathAffinity>,
) -> Vec<usize> {
    let accounts = serving_provider_accounts(path);
    let Some(affinity) = affinity else {
        return accounts.iter().map(|serving| serving.index).collect();
    };
    let mut ordered_indices = Vec::with_capacity(accounts.len());
    for tier in priority_tiers_of(&accounts) {
        let ordered = rendezvous_order(&affinity.binding.key, &tier);
        let (bound, others): (Vec<ServingAccount<'_>>, Vec<ServingAccount<'_>>) = ordered
            .into_iter()
            .partition(|serving| serving.account.id == affinity.bound_account_id);
        ordered_indices.extend(bound.iter().chain(&others).map(|serving| serving.index));
    }
    ordered_indices
}

/// `affinityAfterAnswer`: the binding stays put when its account answered,
/// was only full, or a lower tier answered; it follows another account of
/// its tier that answered instead.
pub(crate) fn affinity_after_answer(
    affinity: &PathAffinity,
    answered_account_id: &str,
    is_bound_account_only_full: bool,
) -> AffinityChoice {
    let is_answered_in_tier = affinity
        .bound_tier
        .iter()
        .any(|id| id == answered_account_id);
    if answered_account_id == affinity.bound_account_id
        || is_bound_account_only_full
        || !is_answered_in_tier
    {
        return AffinityChoice {
            provider_account_id: affinity.bound_account_id.clone(),
            state: affinity.bound_state,
        };
    }
    let state = if answered_account_id == affinity.home_account_id {
        AffinityState::Home
    } else {
        AffinityState::Moved
    };
    AffinityChoice {
        provider_account_id: answered_account_id.to_owned(),
        state,
    }
}

/// `rendezvousOrder`: accounts by `sha256(binding key + account id)`,
/// highest first; ties keep their order, as JavaScript's stable sort does.
fn rendezvous_order<'p>(
    binding_key: &str,
    accounts: &[ServingAccount<'p>],
) -> Vec<ServingAccount<'p>> {
    let mut scored: Vec<([u8; 32], ServingAccount<'p>)> = accounts
        .iter()
        .map(|serving| {
            let score: [u8; 32] =
                Sha256::digest(format!("{binding_key}{}", serving.account.id)).into();
            (score, *serving)
        })
        .collect();
    scored.sort_by(|(left, _), (right, _)| right.cmp(left));
    scored.into_iter().map(|(_, serving)| serving).collect()
}
