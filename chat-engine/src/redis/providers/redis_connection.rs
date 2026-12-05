use std::time::Duration;

use redis::aio::{ConnectionManager, ConnectionManagerConfig, PubSubStream};
use redis::{Client, RedisResult};

const RESPONSE_TIMEOUT: Duration = Duration::from_secs(5);
const CONNECTION_TIMEOUT: Duration = Duration::from_secs(5);

pub(crate) struct RedisConnection {
    client: Client,
    commands: ConnectionManager,
}

impl RedisConnection {
    pub(crate) fn new(url: &str) -> RedisResult<Self> {
        let client = Client::open(url)?;
        let config = ConnectionManagerConfig::new()
            .set_response_timeout(Some(RESPONSE_TIMEOUT))
            .set_connection_timeout(Some(CONNECTION_TIMEOUT));
        let commands = ConnectionManager::new_lazy_with_config(client.clone(), config)?;
        Ok(Self { client, commands })
    }

    pub(crate) fn client(&self) -> ConnectionManager {
        self.commands.clone()
    }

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
