//! Hands a Usage Log to the queue worker, the counterpart of
//! `src/usage/jobs/usage.producer.ts`: an event on the chat engine stream
//! instead of a BullMQ job, appended in the background so the client never
//! waits for it. A failed Attempt's Provider Account events go the same way,
//! once the client has its response (ADR 0114).

use std::sync::Arc;

use tokio_util::task::TaskTracker;

use crate::chat_engine::models::chat_engine_events::USAGE_LOG_EVENT_KIND;
use crate::chat_engine::providers::chat_engine_event_appender::ChatEngineEventAppender;
use crate::upstream::models::provider_account_event::{
    ProviderAccountChange, ProviderAccountEvent,
};
use crate::usage::models::usage_job::UsageJob;

pub(crate) struct UsageProducer {
    appender: Arc<ChatEngineEventAppender>,
    /// Shutdown waits for the appends in flight.
    tasks: TaskTracker,
}

impl UsageProducer {
    pub(crate) fn new(appender: Arc<ChatEngineEventAppender>, tasks: TaskTracker) -> Self {
        Self { appender, tasks }
    }

    /// Appends the Usage Log, and before it the events of its failed
    /// Attempts' Provider Accounts.
    pub(crate) fn enqueue(&self, mut job: UsageJob) {
        let events = std::mem::take(&mut job.provider_account_events);
        let appender = Arc::clone(&self.appender);
        self.tasks.spawn(async move {
            append_provider_account_events(&appender, events).await;
            appender.append(USAGE_LOG_EVENT_KIND, job).await;
        });
    }

    /// Appends the events of a request that leaves no Usage Log.
    pub(crate) fn enqueue_provider_account_events(&self, events: Vec<ProviderAccountEvent>) {
        if events.is_empty() {
            return;
        }
        let appender = Arc::clone(&self.appender);
        self.tasks
            .spawn(async move { append_provider_account_events(&appender, events).await });
    }
}

async fn append_provider_account_events(
    appender: &ChatEngineEventAppender,
    events: Vec<ProviderAccountEvent>,
) {
    for event in events {
        let kind = event.kind();
        match event.change {
            ProviderAccountChange::Failure(payload) | ProviderAccountChange::Exhausted(payload) => {
                appender.append_with_id(event.id, kind, payload).await;
            }
            ProviderAccountChange::Disable(payload) => {
                appender.append_with_id(event.id, kind, payload).await;
            }
        }
    }
}
