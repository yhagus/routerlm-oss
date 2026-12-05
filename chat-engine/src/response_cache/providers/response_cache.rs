//! Answers kept per API Key, the counterpart of
//! `src/response-cache/providers/response-cache.ts`. Nest and the engine read
//! and write the same entries: same keys, same sealed JSON, same 1 MiB cap.
//! Clearing an API Key's entries stays with Nest.

use std::sync::Arc;

use redis::AsyncCommands as _;
use serde::Deserialize;
use serde_json::json;

use crate::inference::models::internal_format::TokenUsage;
use crate::libs::models::js_json::to_js_json;
use crate::redis::providers::redis_connection::RedisConnection;
use crate::response_cache::models::response_cache_keys::response_cache_key_of;
use crate::response_cache::models::response_cache_question::ResponseCacheQuestion;
use crate::response_cache::providers::response_cache_cipher::ResponseCacheCipher;
use crate::usage::models::usage_job::FinishReason;

/// `MAX_CACHED_ANSWER_BYTES`: larger answers are not kept.
const MAX_CACHED_ANSWER_BYTES: usize = 1_048_576;

/// `CachedAnswer`: what a hit answers and records.
pub(crate) struct CachedAnswer {
    pub(crate) body: String,
    pub(crate) usage: Option<TokenUsage>,
    pub(crate) finish_reason: FinishReason,
    pub(crate) tool_call_count: usize,
}

/// `AnsweredRequest`: a served answer, from its Usage Log.
pub(crate) struct AnsweredRequest {
    pub(crate) body: String,
    pub(crate) usage: Option<TokenUsage>,
    pub(crate) finish_reason: Option<FinishReason>,
    pub(crate) tool_call_count: usize,
}

pub(crate) struct ResponseCache {
    redis: Arc<RedisConnection>,
    cipher: ResponseCacheCipher,
}

impl ResponseCache {
    pub(crate) fn new(redis: Arc<RedisConnection>, cipher: ResponseCacheCipher) -> Self {
        Self { redis, cipher }
    }

    /// `lookup`: the kept answer, or `None` when there is none, it does not
    /// open for this question, or Redis failed.
    pub(crate) async fn lookup(&self, question: &ResponseCacheQuestion) -> Option<CachedAnswer> {
        let key = self.key_of(question);
        let sealed: Option<Vec<u8>> = match self.redis.client().get(&key).await {
            Ok(sealed) => sealed,
            Err(error) => {
                tracing::warn!("Could not read a Response Cache entry: {error}");
                return None;
            }
        };
        let plaintext = self.cipher.open(&question.material, &sealed?)?;
        cached_answer_of(&plaintext)
    }

    /// `keep`: keeps an answer that finished normally, for `ttl_seconds`.
    pub(crate) async fn keep(
        &self,
        question: &ResponseCacheQuestion,
        answered: AnsweredRequest,
        ttl_seconds: u64,
    ) {
        let Some(finish_reason) = answered.finish_reason.filter(is_kept) else {
            return;
        };
        let answer = json!({
            "body": answered.body,
            "usage": answered.usage,
            "finishReason": finish_reason,
            "toolCallCount": answered.tool_call_count,
        });
        let plaintext = to_js_json(&answer);
        if plaintext.len() > MAX_CACHED_ANSWER_BYTES {
            return;
        }
        let sealed = self.cipher.seal(&question.material, plaintext.as_bytes());
        let kept: redis::RedisResult<()> = self
            .redis
            .client()
            .set_ex(self.key_of(question), sealed, ttl_seconds)
            .await;
        if let Err(error) = kept {
            tracing::warn!("Could not keep a Response Cache entry: {error}");
        }
    }

    fn key_of(&self, question: &ResponseCacheQuestion) -> String {
        response_cache_key_of(
            &question.api_key_id,
            &self.cipher.entry_id_of(&question.material),
        )
    }
}

/// `KEPT_FINISH_REASONS`.
fn is_kept(finish_reason: &FinishReason) -> bool {
    matches!(
        finish_reason,
        FinishReason::Stop | FinishReason::Length | FinishReason::ToolCalls
    )
}

/// `cachedAnswerSchema`, as Nest writes an entry.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct StoredAnswer {
    body: String,
    usage: Option<StoredUsage>,
    finish_reason: KeptFinishReason,
    tool_call_count: f64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct StoredUsage {
    input_tokens: Option<f64>,
    output_tokens: Option<f64>,
    cache_read_tokens: Option<f64>,
    cache_write_tokens: Option<f64>,
    reasoning_tokens: Option<f64>,
    credit_cost: Option<f64>,
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
enum KeptFinishReason {
    Stop,
    Length,
    ToolCalls,
}

/// `cachedAnswerOf`: `None` for an entry that does not hold a valid answer.
fn cached_answer_of(plaintext: &[u8]) -> Option<CachedAnswer> {
    let stored: StoredAnswer = serde_json::from_slice(plaintext).ok()?;
    let usage = match stored.usage {
        None => None,
        Some(usage) => {
            let counts = [
                usage.input_tokens,
                usage.output_tokens,
                usage.cache_read_tokens,
                usage.cache_write_tokens,
                usage.reasoning_tokens,
            ];
            let are_counts_valid = counts.iter().flatten().all(|&count| is_count(count));
            let is_cost_valid = usage.credit_cost.is_none_or(|cost| cost >= 0.0);
            if !are_counts_valid || !is_cost_valid {
                return None;
            }
            Some(TokenUsage {
                input_tokens: usage.input_tokens,
                output_tokens: usage.output_tokens,
                cache_read_tokens: usage.cache_read_tokens,
                cache_write_tokens: usage.cache_write_tokens,
                reasoning_tokens: usage.reasoning_tokens,
                credit_cost: usage.credit_cost,
            })
        }
    };
    if !is_count(stored.tool_call_count) {
        return None;
    }
    #[expect(
        clippy::cast_possible_truncation,
        clippy::cast_sign_loss,
        reason = "checked to be a non-negative whole number"
    )]
    let tool_call_count = stored.tool_call_count as usize;
    Some(CachedAnswer {
        body: stored.body,
        usage,
        finish_reason: match stored.finish_reason {
            KeptFinishReason::Stop => FinishReason::Stop,
            KeptFinishReason::Length => FinishReason::Length,
            KeptFinishReason::ToolCalls => FinishReason::ToolCalls,
        },
        tool_call_count,
    })
}

/// A non-negative whole number, as `z.number().int().nonnegative()` accepts.
fn is_count(value: f64) -> bool {
    value >= 0.0 && value.fract() == 0.0 && value.is_finite()
}
