//! Hands a Usage Log to the queue worker, the counterpart of
//! `src/usage/jobs/usage.producer.ts`: an event on the chat engine stream
//! instead of a BullMQ job, appended in the background so the client never
//! waits for it.

use std::sync::Arc;

use tokio_util::task::TaskTracker;

use crate::chat_engine::models::chat_engine_events::USAGE_LOG_EVENT_KIND;
use crate::chat_engine::providers::chat_engine_event_appender::ChatEngineEventAppender;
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

    pub(crate) fn enqueue(&self, job: UsageJob) {
        let appender = Arc::clone(&self.appender);
        self.tasks
            .spawn(async move { appender.append(USAGE_LOG_EVENT_KIND, job).await });
    }
}
