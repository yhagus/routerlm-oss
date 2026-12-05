//! `chat-engine healthcheck`: asks the engine running on this host for
//! `GET /health` and exits 0 on a 200, 1 otherwise. Compose, the stack and
//! the load tests call it, since the distroless image has no curl. It reads
//! only `PORT`.

use std::io::{Read as _, Write as _};
use std::net::{Ipv4Addr, SocketAddr, TcpStream};
use std::process::ExitCode;
use std::time::Duration;

const DEFAULT_PORT: u16 = 3100;
const TIMEOUT: Duration = Duration::from_secs(5);
const REQUEST: &[u8] = b"GET /health HTTP/1.0\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n";
const OK_STATUS_LINE_PREFIXES: [&str; 2] = ["HTTP/1.0 200", "HTTP/1.1 200"];

pub(crate) fn run() -> ExitCode {
    if is_healthy() {
        ExitCode::SUCCESS
    } else {
        ExitCode::FAILURE
    }
}

fn is_healthy() -> bool {
    let port = std::env::var("PORT")
        .ok()
        .filter(|port| !port.is_empty())
        .map_or(Some(DEFAULT_PORT), |port| port.parse().ok());
    let Some(port) = port else {
        return false;
    };
    let address = SocketAddr::from((Ipv4Addr::LOCALHOST, port));
    let Ok(mut stream) = TcpStream::connect_timeout(&address, TIMEOUT) else {
        return false;
    };
    if stream.set_read_timeout(Some(TIMEOUT)).is_err() || stream.write_all(REQUEST).is_err() {
        return false;
    }
    let mut answer = Vec::new();
    let _ = stream.read_to_end(&mut answer);
    let answer = String::from_utf8_lossy(&answer);
    OK_STATUS_LINE_PREFIXES
        .iter()
        .any(|prefix| answer.starts_with(prefix))
}
