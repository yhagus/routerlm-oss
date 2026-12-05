//! Reads an upstream's server-sent events, the counterpart of
//! `src/inference/protocols/server-sent-events.ts`: events end at a blank
//! line (`\r?\n\r?\n`), `data:` lines join with `\n`, comments and other
//! fields are skipped, and the bytes are decoded as `TextDecoder` decodes a
//! stream (a character split between packets waits for its rest; invalid
//! bytes become U+FFFD; a leading byte order mark is dropped).

const DATA_FIELD: &str = "data:";
const EVENT_FIELD: &str = "event:";
const BYTE_ORDER_MARK: char = '\u{feff}';

/// `ServerSentEvent`.
#[derive(Clone, Debug)]
pub(crate) struct ServerSentEvent {
    #[expect(dead_code, reason = "Nest's parsers read only the data, too")]
    pub(crate) event: Option<String>,
    pub(crate) data: String,
}

/// `ServerSentEventDecoder`.
#[derive(Default)]
pub(crate) struct ServerSentEventDecoder {
    undecoded: Vec<u8>,
    buffered: String,
    has_decoded: bool,
}

impl ServerSentEventDecoder {
    /// The events a chunk completes.
    pub(crate) fn push(&mut self, chunk: &[u8]) -> Vec<ServerSentEvent> {
        self.undecoded.extend_from_slice(chunk);
        let decoded = self.decode_complete_characters();
        self.append(&decoded);
        let mut events = Vec::new();
        while let Some((block_end, next_start)) = event_separator_in(&self.buffered) {
            if let Some(event) = parse_event_block(&self.buffered[..block_end]) {
                events.push(event);
            }
            self.buffered.drain(..next_start);
        }
        events
    }

    /// The event the stream's last bytes hold, if any.
    pub(crate) fn end(&mut self) -> Vec<ServerSentEvent> {
        let rest = String::from_utf8_lossy(&std::mem::take(&mut self.undecoded)).into_owned();
        self.append(&rest);
        let last = parse_event_block(&std::mem::take(&mut self.buffered));
        last.into_iter().collect()
    }

    fn append(&mut self, decoded: &str) {
        if decoded.is_empty() {
            return;
        }
        let decoded = if self.has_decoded {
            decoded
        } else {
            decoded.strip_prefix(BYTE_ORDER_MARK).unwrap_or(decoded)
        };
        self.has_decoded = true;
        self.buffered.push_str(decoded);
    }

    /// Decodes every complete character, keeping an incomplete one at the end.
    fn decode_complete_characters(&mut self) -> String {
        let mut decoded = String::new();
        let mut rest: &[u8] = &self.undecoded;
        loop {
            match std::str::from_utf8(rest) {
                Ok(valid) => {
                    decoded.push_str(valid);
                    rest = &[];
                    break;
                }
                Err(error) => {
                    let (valid, after) = rest.split_at(error.valid_up_to());
                    decoded.push_str(&String::from_utf8_lossy(valid));
                    match error.error_len() {
                        Some(invalid_length) => {
                            decoded.push(char::REPLACEMENT_CHARACTER);
                            rest = &after[invalid_length..];
                        }
                        None => {
                            rest = after;
                            break;
                        }
                    }
                }
            }
        }
        self.undecoded = rest.to_vec();
        decoded
    }
}

/// The first `\r?\n\r?\n` in `text`: where the block before it ends and the
/// next one starts.
fn event_separator_in(text: &str) -> Option<(usize, usize)> {
    let bytes = text.as_bytes();
    let line_break_at = |at: usize| -> Option<usize> {
        match (bytes.get(at), bytes.get(at + 1)) {
            (Some(b'\n'), _) => Some(at + 1),
            (Some(b'\r'), Some(b'\n')) => Some(at + 2),
            _ => None,
        }
    };
    (0..bytes.len()).find_map(|start| {
        let after_first = line_break_at(start)?;
        let after_second = line_break_at(after_first)?;
        Some((start, after_second))
    })
}

fn parse_event_block(block: &str) -> Option<ServerSentEvent> {
    let mut event = None;
    let mut data_lines: Vec<&str> = Vec::new();
    for line in lines_of(block) {
        if let Some(value) = line.strip_prefix(DATA_FIELD) {
            data_lines.push(field_value(value));
        } else if let Some(value) = line.strip_prefix(EVENT_FIELD) {
            event = Some(field_value(value).to_owned());
        }
    }
    if data_lines.is_empty() {
        return None;
    }
    Some(ServerSentEvent {
        event,
        data: data_lines.join("\n"),
    })
}

/// `block.split(/\r?\n/)`.
fn lines_of(block: &str) -> Vec<&str> {
    let mut lines: Vec<&str> = block.split('\n').collect();
    let last = lines.len() - 1;
    for line in &mut lines[..last] {
        *line = line.strip_suffix('\r').unwrap_or(line);
    }
    lines
}

fn field_value(value: &str) -> &str {
    value.strip_prefix(' ').unwrap_or(value)
}
