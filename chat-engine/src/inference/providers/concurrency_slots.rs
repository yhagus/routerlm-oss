//! Concurrency Limit slots in Redis, the counterpart of
//! `src/inference/providers/concurrency-slots.ts`. Nest and the engine take,
//! renew and give back the same slots with the same scripts and keys, so one
//! limit holds across both engines.
//!
//! A slot is a ticket in the holder's `held` sorted set, scored by when its
//! lease ends; a request keeps renewing it while it runs. A request that finds
//! every slot taken joins the holder's line, describes itself for the Waiting
//! Requests page, and tries again whenever a slot is announced as freed (or
//! every half second) until its wait budget runs out.

use std::sync::Arc;
use std::time::{Duration, Instant};

use futures_util::StreamExt as _;
use redis::aio::ConnectionManager;
use serde_json::{Map, Value, json};
use time::OffsetDateTime;
use tokio::sync::broadcast;
use tokio_util::sync::CancellationToken;
use tokio_util::task::TaskTracker;
use uuid::Uuid;

use crate::inference::models::concurrency_keys::{
    TICKET_SEQUENCE_KEY, WAITING_REQUEST_LEASES_KEY, WAITING_REQUESTS_KEY, holder_key_of,
    slot_keys_of,
};
use crate::inference::models::concurrency_slot::{
    SlotHolder, SlotHolderKind, SlotWait, SlotWaitAbandoned, SlotWaitFailure,
    slot_wait_exceeded_error,
};
use crate::inference::models::usage_meter::UsageMeter;
use crate::libs::models::iso_date::iso_string_of;
use crate::libs::models::js_json::to_js_json;
use crate::redis::providers::redis_connection::RedisConnection;
use crate::snapshot::providers::snapshot_service::SnapshotService;

const TAKE_SCRIPT: &str = include_str!("lua/concurrency_slots_take.lua");
const RENEW_SCRIPT: &str = include_str!("lua/concurrency_slots_renew.lua");
const DESCRIBE_WAITER_SCRIPT: &str = include_str!("lua/concurrency_slots_describe_waiter.lua");

const SLOT_FREED_CHANNEL: &str = "routerlm:concurrency-slot-freed";
const HELD_LEASE_MS: u64 = 30_000;
const WAITER_LEASE_MS: u64 = 3_000;
const LEASE_RENEWAL_INTERVAL: Duration = Duration::from_secs(10);
const WAKE_UP_POLL: Duration = Duration::from_millis(500);
const TAKE_SCRIPT_KEY_COUNT: u8 = 4;
const DESCRIBE_WAITER_SCRIPT_KEY_COUNT: u8 = 2;
/// Freed-slot announces buffered per waiting request; a waiter that falls
/// further behind just tries again.
const FREED_ANNOUNCE_BUFFER: usize = 256;
const FIRST_RESUBSCRIBE_DELAY: Duration = Duration::from_millis(100);
const MAX_RESUBSCRIBE_DELAY: Duration = Duration::from_secs(5);

enum TakeOutcome {
    Taken,
    Full,
    /// Redis failed: the request goes on without a slot, as on Nest.
    Unavailable,
}

/// A slot a request holds, given back when dropped. Uncounted when the holder
/// has no limit or Redis could not count it.
#[must_use = "dropping a slot gives it back at once"]
pub(crate) struct HeldSlot {
    lease: Option<Lease>,
}

impl HeldSlot {
    /// `UNCOUNTED_SLOT`.
    pub(crate) fn uncounted() -> Self {
        Self { lease: None }
    }

    fn is_counted(&self) -> bool {
        self.lease.is_some()
    }
}

struct Lease {
    redis: ConnectionManager,
    holder: SlotHolder,
    ticket: String,
    renewal: CancellationToken,
    tasks: TaskTracker,
}

impl Drop for Lease {
    /// `release`: stops the renewal and gives the slot back in the background.
    fn drop(&mut self) {
        self.renewal.cancel();
        if tokio::runtime::Handle::try_current().is_err() {
            return;
        }
        self.tasks.spawn(give_back(
            self.redis.clone(),
            self.holder.clone(),
            std::mem::take(&mut self.ticket),
        ));
    }
}

/// `TakenSlot`: the slot, and which of the holders asked it belongs to.
pub(crate) struct TakenSlot {
    pub(crate) holder_index: usize,
    pub(crate) slot: HeldSlot,
}

pub(crate) struct ConcurrencySlots {
    redis: Arc<RedisConnection>,
    snapshot: Arc<SnapshotService>,
    freed: broadcast::Sender<String>,
    tasks: TaskTracker,
}

impl ConcurrencySlots {
    pub(crate) fn new(
        redis: Arc<RedisConnection>,
        snapshot: Arc<SnapshotService>,
        tasks: TaskTracker,
    ) -> Self {
        let (freed, _) = broadcast::channel(FREED_ANNOUNCE_BUFFER);
        Self {
            redis,
            snapshot,
            freed,
            tasks,
        }
    }

    /// Hears freed slots on `routerlm:concurrency-slot-freed`, from Nest and
    /// from every engine, and wakes the requests waiting for them. Subscribes
    /// again after the connection drops, until `shutdown`.
    pub(crate) async fn hear_freed_slots(&self, shutdown: CancellationToken) {
        let mut retry_delay = FIRST_RESUBSCRIBE_DELAY;
        loop {
            let subscribed = shutdown
                .run_until_cancelled(self.redis.create_subscriber(SLOT_FREED_CHANNEL))
                .await;
            match subscribed {
                None => return,
                Some(Ok(mut announces)) => {
                    retry_delay = FIRST_RESUBSCRIBE_DELAY;
                    loop {
                        match shutdown.run_until_cancelled(announces.next()).await {
                            None => return,
                            Some(Some(announce)) => {
                                if let Ok(holder_key) = announce.get_payload::<String>() {
                                    // No receiver means no request is waiting.
                                    let _ = self.freed.send(holder_key);
                                }
                            }
                            Some(None) => break,
                        }
                    }
                    tracing::warn!("lost the subscription to {SLOT_FREED_CHANNEL}");
                }
                Some(Err(error)) => {
                    tracing::warn!("Freed concurrency slots not heard yet: {error}");
                }
            }
            if shutdown
                .run_until_cancelled(tokio::time::sleep(retry_delay))
                .await
                .is_none()
            {
                return;
            }
            retry_delay = (retry_delay * 2).min(MAX_RESUBSCRIBE_DELAY);
        }
    }

    /// `takeIfFree`: a slot without waiting, or `None` when all are taken.
    pub(crate) async fn take_if_free(&self, holder: &SlotHolder) -> Option<HeldSlot> {
        let Some(limit) = self.current_limit(holder) else {
            return Some(HeldSlot::uncounted());
        };
        let ticket = Uuid::new_v4().to_string();
        match self.take(holder, &ticket, limit, false).await {
            TakeOutcome::Taken => Some(self.leased(holder, ticket)),
            TakeOutcome::Full => None,
            TakeOutcome::Unavailable => {
                self.tasks
                    .spawn(withdraw(self.redis.client(), vec![holder.clone()], ticket));
                Some(HeldSlot::uncounted())
            }
        }
    }

    /// `takeFirstFree`: waits in line at every holder at once and takes the
    /// first slot that frees, or fails once the wait budget runs out.
    pub(crate) async fn take_first_free(
        &self,
        holders: &[SlotHolder],
        wait: &mut SlotWait<'_>,
        meter: &mut UsageMeter,
    ) -> Result<TakenSlot, SlotWaitFailure> {
        match self.wait_in_line(holders, wait, meter, None).await {
            Ok(Some(taken)) => Ok(taken),
            Ok(None) => Err(SlotWaitFailure::Exceeded(slot_wait_exceeded_error(
                holders
                    .first()
                    .map_or(SlotHolderKind::ApiKey, |holder| holder.kind),
            ))),
            Err(SlotWaitAbandoned) => Err(SlotWaitFailure::Abandoned),
        }
    }

    /// `takeWithinGrace`: waits in line at one holder for at most `grace`,
    /// within the request's wait budget; `None` when no slot freed in time.
    pub(crate) async fn take_within_grace(
        &self,
        holder: &SlotHolder,
        wait: &mut SlotWait<'_>,
        meter: &mut UsageMeter,
        grace: Duration,
    ) -> Result<Option<HeldSlot>, SlotWaitAbandoned> {
        let gives_up_at = Instant::now() + grace;
        let taken = self
            .wait_in_line(std::slice::from_ref(holder), wait, meter, Some(gives_up_at))
            .await?;
        Ok(taken.map(|taken| taken.slot))
    }

    /// `waitInLine`: gives up at the request's wait deadline, or at
    /// `gives_up_at` when that comes first.
    async fn wait_in_line(
        &self,
        holders: &[SlotHolder],
        wait: &mut SlotWait<'_>,
        meter: &mut UsageMeter,
        gives_up_at: Option<Instant>,
    ) -> Result<Option<TakenSlot>, SlotWaitAbandoned> {
        let ticket = Uuid::new_v4().to_string();
        let started = Instant::now();
        // Subscribed before the first take, so no slot freed after it is missed.
        let mut freed = self.freed.subscribe();
        let mut places = TicketPlaces::default();
        let mut description: Option<String> = None;
        let outcome = loop {
            match self
                .take_any_in_turn(holders, &ticket, wait, &mut places)
                .await
            {
                Err(abandoned) => break Err(abandoned),
                Ok(Some(taken)) => break Ok(Some(taken)),
                Ok(None) => {}
            }
            let described = match &description {
                Some(described) => described.clone(),
                None => description
                    .insert(self.description_of(holders, wait, meter))
                    .clone(),
            };
            self.describe_waiter(&ticket, &described).await;
            match self
                .wait_for_turn(holders, wait, &mut freed, gives_up_at)
                .await
            {
                Ok(true) => {}
                Ok(false) => break Ok(None),
                Err(abandoned) => break Err(abandoned),
            }
        };
        let taken_index = match &outcome {
            Ok(Some(taken)) if taken.slot.is_counted() => Some(taken.holder_index),
            _ => None,
        };
        let holders_to_leave: Vec<SlotHolder> = places
            .holders_asked
            .iter()
            .filter(|&&index| Some(index) != taken_index)
            .map(|&index| holders[index].clone())
            .collect();
        if !holders_to_leave.is_empty() || description.is_some() {
            self.tasks
                .spawn(withdraw(self.redis.client(), holders_to_leave, ticket));
        }
        if places.has_joined_line {
            meter.slot_waited(started.elapsed());
        }
        outcome
    }

    async fn take_any_in_turn(
        &self,
        holders: &[SlotHolder],
        ticket: &str,
        wait: &SlotWait<'_>,
        places: &mut TicketPlaces,
    ) -> Result<Option<TakenSlot>, SlotWaitAbandoned> {
        if wait.client_gone.is_cancelled() {
            return Err(SlotWaitAbandoned);
        }
        for (holder_index, holder) in holders.iter().enumerate() {
            let uncounted = Ok(Some(TakenSlot {
                holder_index,
                slot: HeldSlot::uncounted(),
            }));
            let Some(limit) = self.current_limit(holder) else {
                return uncounted;
            };
            if !places.holders_asked.contains(&holder_index) {
                places.holders_asked.push(holder_index);
            }
            match self.take(holder, ticket, limit, true).await {
                TakeOutcome::Taken => {
                    return Ok(Some(TakenSlot {
                        holder_index,
                        slot: self.leased(holder, ticket.to_owned()),
                    }));
                }
                TakeOutcome::Unavailable => return uncounted,
                TakeOutcome::Full => places.has_joined_line = true,
            }
        }
        Ok(None)
    }

    /// `waitForTurn`: `false` once the wait budget (or `gives_up_at`) has run
    /// out, else waits for a freed slot of one of the holders, or half a
    /// second.
    async fn wait_for_turn(
        &self,
        holders: &[SlotHolder],
        wait: &mut SlotWait<'_>,
        freed: &mut broadcast::Receiver<String>,
        gives_up_at: Option<Instant>,
    ) -> Result<bool, SlotWaitAbandoned> {
        let budget_deadline = wait.deadline(|| self.wait_budget());
        let deadline = gives_up_at.map_or(budget_deadline, |gives_up_at| {
            gives_up_at.min(budget_deadline)
        });
        let now = Instant::now();
        if deadline <= now {
            return Ok(false);
        }
        let holder_keys: Vec<String> = holders.iter().map(holder_key_of).collect();
        tokio::select! {
            () = wait.client_gone.cancelled() => Err(SlotWaitAbandoned),
            () = tokio::time::sleep((deadline - now).min(WAKE_UP_POLL)) => Ok(true),
            () = next_freed_slot_of(&holder_keys, freed) => Ok(true),
        }
    }

    /// `descriptionOf`: the Waiting Request descriptor, as JSON.
    fn description_of(
        &self,
        holders: &[SlotHolder],
        wait: &mut SlotWait<'_>,
        meter: &UsageMeter,
    ) -> String {
        let remaining = wait
            .deadline(|| self.wait_budget())
            .saturating_duration_since(Instant::now());
        let now = OffsetDateTime::now_utc();
        let mut descriptor = Map::new();
        descriptor.insert("waitingSince".to_owned(), json!(iso_string_of(now)));
        descriptor.insert("deadline".to_owned(), json!(iso_string_of(now + remaining)));
        descriptor.insert("waitsFor".to_owned(), waits_for_of(holders));
        descriptor.extend(meter.waiting_requester());
        to_js_json(&Value::Object(descriptor))
    }

    async fn describe_waiter(&self, ticket: &str, description: &str) {
        let described: redis::RedisResult<()> = redis::cmd("EVAL")
            .arg(DESCRIBE_WAITER_SCRIPT)
            .arg(DESCRIBE_WAITER_SCRIPT_KEY_COUNT)
            .arg(WAITING_REQUESTS_KEY)
            .arg(WAITING_REQUEST_LEASES_KEY)
            .arg(ticket)
            .arg(description)
            .arg(WAITER_LEASE_MS)
            .query_async(&mut self.redis.client())
            .await;
        if let Err(error) = described {
            tracing::warn!("Waiting Request not described: {error}");
        }
    }

    /// `waitBudgetMs`: the snapshot's `concurrencyWaitSeconds`.
    fn wait_budget(&self) -> Duration {
        let seconds = self
            .snapshot
            .current()
            .map_or(0, |published| published.snapshot.concurrency_wait_seconds);
        Duration::from_secs(seconds)
    }

    fn current_limit(&self, holder: &SlotHolder) -> Option<u64> {
        let published = self.snapshot.current();
        holder.current_limit(published.as_ref().map(|published| &published.snapshot))
    }

    async fn take(
        &self,
        holder: &SlotHolder,
        ticket: &str,
        limit: u64,
        joins_line: bool,
    ) -> TakeOutcome {
        let keys = slot_keys_of(holder);
        let taken: redis::RedisResult<i64> = redis::cmd("EVAL")
            .arg(TAKE_SCRIPT)
            .arg(TAKE_SCRIPT_KEY_COUNT)
            .arg(&keys.held)
            .arg(&keys.line)
            .arg(&keys.line_leases)
            .arg(TICKET_SEQUENCE_KEY)
            .arg(ticket)
            .arg(limit)
            .arg(HELD_LEASE_MS)
            .arg(u8::from(joins_line))
            .arg(WAITER_LEASE_MS)
            .query_async(&mut self.redis.client())
            .await;
        match taken {
            Ok(1) => TakeOutcome::Taken,
            Ok(_) => TakeOutcome::Full,
            Err(error) => {
                tracing::warn!(
                    "Concurrency of {} not counted: {error}",
                    holder_key_of(holder)
                );
                TakeOutcome::Unavailable
            }
        }
    }

    /// `leased`: renews the slot's lease until the slot is dropped.
    fn leased(&self, holder: &SlotHolder, ticket: String) -> HeldSlot {
        let renewal = CancellationToken::new();
        self.tasks.spawn(renew_until_released(
            self.redis.client(),
            holder.clone(),
            ticket.clone(),
            renewal.clone(),
        ));
        HeldSlot {
            lease: Some(Lease {
                redis: self.redis.client(),
                holder: holder.clone(),
                ticket,
                renewal,
                tasks: self.tasks.clone(),
            }),
        }
    }
}

/// Which holders a ticket asked, by index, and whether it joined a line.
#[derive(Default)]
struct TicketPlaces {
    holders_asked: Vec<usize>,
    has_joined_line: bool,
}

/// Resolves on the next announce that frees a slot of one of `holder_keys`,
/// or when announces were missed. Never resolves once nothing can announce.
async fn next_freed_slot_of(holder_keys: &[String], freed: &mut broadcast::Receiver<String>) {
    loop {
        match freed.recv().await {
            Ok(holder_key) if holder_keys.contains(&holder_key) => return,
            Ok(_) => {}
            Err(broadcast::error::RecvError::Lagged(_)) => return,
            Err(broadcast::error::RecvError::Closed) => std::future::pending().await,
        }
    }
}

/// `waitsForOf`.
fn waits_for_of(holders: &[SlotHolder]) -> Value {
    match holders.first() {
        Some(first) if first.kind == SlotHolderKind::ApiKey => {
            json!({ "kind": "api-key", "apiKeyId": first.id })
        }
        _ => json!({
            "kind": "provider-accounts",
            "providerAccountIds": holders.iter().map(|holder| holder.id.as_str()).collect::<Vec<_>>(),
        }),
    }
}

async fn renew_until_released(
    mut redis: ConnectionManager,
    holder: SlotHolder,
    ticket: String,
    renewal: CancellationToken,
) {
    let held = slot_keys_of(&holder).held;
    loop {
        if renewal
            .run_until_cancelled(tokio::time::sleep(LEASE_RENEWAL_INTERVAL))
            .await
            .is_none()
        {
            return;
        }
        let renewed: redis::RedisResult<()> = redis::cmd("EVAL")
            .arg(RENEW_SCRIPT)
            .arg(1)
            .arg(&held)
            .arg(&ticket)
            .arg(HELD_LEASE_MS)
            .query_async(&mut redis)
            .await;
        if let Err(error) = renewed {
            tracing::warn!("Slot of {} not renewed: {error}", holder_key_of(&holder));
        }
    }
}

/// `giveBack`: frees the slot and announces it, in one transaction.
async fn give_back(mut redis: ConnectionManager, holder: SlotHolder, ticket: String) {
    let given_back: redis::RedisResult<()> = redis::pipe()
        .atomic()
        .zrem(slot_keys_of(&holder).held, &ticket)
        .ignore()
        .publish(SLOT_FREED_CHANNEL, holder_key_of(&holder))
        .ignore()
        .query_async(&mut redis)
        .await;
    if let Err(error) = given_back {
        tracing::warn!("Slot of {} not given back: {error}", holder_key_of(&holder));
    }
}

/// `withdraw`: drops the Waiting Request and the ticket's places at
/// `holders`, and announces each so the next in line tries again.
async fn withdraw(mut redis: ConnectionManager, holders: Vec<SlotHolder>, ticket: String) {
    let mut transaction = redis::pipe();
    transaction
        .atomic()
        .hdel(WAITING_REQUESTS_KEY, &ticket)
        .ignore()
        .zrem(WAITING_REQUEST_LEASES_KEY, &ticket)
        .ignore();
    for holder in &holders {
        let keys = slot_keys_of(holder);
        transaction
            .zrem(keys.held, &ticket)
            .ignore()
            .zrem(keys.line, &ticket)
            .ignore()
            .zrem(keys.line_leases, &ticket)
            .ignore()
            .publish(SLOT_FREED_CHANNEL, holder_key_of(holder))
            .ignore();
    }
    let withdrawn: redis::RedisResult<()> = transaction.query_async(&mut redis).await;
    if let Err(error) = withdrawn {
        tracing::warn!("Place in line not given up: {error}");
    }
}
