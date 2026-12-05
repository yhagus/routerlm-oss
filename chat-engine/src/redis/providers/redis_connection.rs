//! The engine's Redis connections, like Nest's `RedisConnection`
//! (`src/redis/providers/redis-connection.ts`): one shared command
//! connection, plus a dedicated connection per subscriber.

use std::time::Duration;

use redis::aio::{ConnectionManager, ConnectionManagerConfig, PubSubStream};
use redis::{Client, RedisResult};

/// How long one command waits for its reply.
const RESPONSE_TIMEOUT: Duration = Duration::from_secs(5);
/// How long one attempt to open a connection may take.
const CONNECTION_TIMEOUT: Duration = Duration::from_secs(5);

pub(crate) struct RedisConnection {
    client: Client,
    commands: ConnectionManager,
}

impl RedisConnection {
    /// Prepares the connections without contacting Redis, so the engine starts
    /// (and reports not-ready) while Redis is still down. Fails only on a URL
    /// the Redis client cannot use.
    pub(crate) fn new(url: &str) -> RedisResult<Self> {
        let client = Client::open(url)?;
        let config = ConnectionManagerConfig::new()
            .set_response_timeout(Some(RESPONSE_TIMEOUT))
            .set_connection_timeout(Some(CONNECTION_TIMEOUT));
        let commands = ConnectionManager::new_lazy_with_config(client.clone(), config)?;
        Ok(Self { client, commands })
    }

    /// The shared command connection; it reconnects on its own after a drop.
    /// Cloning it is cheap and every clone uses the same connection.
    pub(crate) fn client(&self) -> ConnectionManager {
        self.commands.clone()
    }

    /// Opens a new connection subscribed to `channel`. The returned stream
    /// ends when the connection drops; the caller subscribes again.
    pub(crate) async fn create_subscriber(&self, channel: &str) -> RedisResult<PubSubStream> {
        let mut pubsub = tokio::time::timeout(CONNECTION_TIMEOUT, self.client.get_async_pubsub())
            .await
            .map_err(|_elapsed| connection_timed_out())??;
        pubsub.subscribe(channel).await?;
        Ok(pubsub.into_on_message())
    }
}

fn connection_timed_out() -> redis::RedisError {
    redis::RedisError::from(std::io::Error::new(
        std::io::ErrorKind::TimedOut,
        "connecting the Redis subscriber timed out",
    ))
}
