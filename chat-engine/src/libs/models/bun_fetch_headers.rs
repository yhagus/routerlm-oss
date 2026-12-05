use url::Url;

const BUN_KNOWN_HEADER_NAMES: [&str; 76] = [
    "Accept",
    "Accept-Charset",
    "Accept-Encoding",
    "Accept-Language",
    "Accept-Ranges",
    "Access-Control-Allow-Credentials",
    "Access-Control-Allow-Headers",
    "Access-Control-Allow-Methods",
    "Access-Control-Allow-Origin",
    "Access-Control-Expose-Headers",
    "Access-Control-Max-Age",
    "Access-Control-Request-Headers",
    "Access-Control-Request-Method",
    "Age",
    "Authorization",
    "Cache-Control",
    "Content-Disposition",
    "Content-Encoding",
    "Content-Language",
    "Content-Location",
    "Content-Range",
    "Content-Security-Policy",
    "Content-Security-Policy-Report-Only",
    "Content-Type",
    "Cookie",
    "Cross-Origin-Embedder-Policy",
    "Cross-Origin-Embedder-Policy-Report-Only",
    "Cross-Origin-Opener-Policy",
    "Cross-Origin-Opener-Policy-Report-Only",
    "Cross-Origin-Resource-Policy",
    "DNT",
    "Date",
    "Default-Style",
    "ETag",
    "Expires",
    "Icy-Metadata",
    "If-Match",
    "If-Modified-Since",
    "If-None-Match",
    "If-Range",
    "If-Unmodified-Since",
    "Last-Modified",
    "Link",
    "Location",
    "Origin",
    "Ping-From",
    "Ping-To",
    "Pragma",
    "Proxy-Authorization",
    "Purpose",
    "Range",
    "Referer",
    "Referrer-Policy",
    "Refresh",
    "Report-To",
    "Sec-Fetch-Dest",
    "Sec-Fetch-Mode",
    "Sec-WebSocket-Accept",
    "Sec-WebSocket-Extensions",
    "Sec-WebSocket-Key",
    "Sec-WebSocket-Protocol",
    "Sec-WebSocket-Version",
    "Server-Timing",
    "Service-Worker",
    "Service-Worker-Allowed",
    "Strict-Transport-Security",
    "Timing-Allow-Origin",
    "Upgrade-Insecure-Requests",
    "User-Agent",
    "Vary",
    "Via",
    "X-Content-Type-Options",
    "X-DNS-Prefetch-Control",
    "X-Frame-Options",
    "X-Temp-Tablet",
    "X-XSS-Protection",
];

const CONNECTION_HEADER: &str = "Connection";
const ACCEPT_HEADER: &str = "Accept";
const HOST_HEADER: &str = "Host";
const ACCEPT_ENCODING_HEADER: &str = "Accept-Encoding";
const DEFAULT_CONNECTION: &str = "keep-alive";
const DEFAULT_ACCEPT: &str = "*/*";
const BUN_ACCEPTED_ENCODINGS: &str = "gzip, deflate, br, zstd";

pub(crate) fn headers_in_bun_fetch_order(
    headers: Vec<(String, String)>,
    url: &str,
) -> Vec<(String, String)> {
    let mut ordered: Vec<(String, String)> = headers
        .into_iter()
        .map(|(name, value)| (bun_spelling_of(name), value))
        .collect();
    ordered.sort_by(|(left, _), (right, _)| left.cmp(right));
    let defaults = [
        (CONNECTION_HEADER, Some(DEFAULT_CONNECTION.to_owned())),
        (ACCEPT_HEADER, Some(DEFAULT_ACCEPT.to_owned())),
        (HOST_HEADER, host_header_of(url)),
        (
            ACCEPT_ENCODING_HEADER,
            Some(BUN_ACCEPTED_ENCODINGS.to_owned()),
        ),
    ];
    for (name, value) in defaults {
        let is_set = ordered
            .iter()
            .any(|(existing, _)| existing.eq_ignore_ascii_case(name));
        if is_set {
            continue;
        }
        if let Some(value) = value {
            ordered.push((name.to_owned(), value));
        }
    }
    ordered
}

fn bun_spelling_of(name: String) -> String {
    BUN_KNOWN_HEADER_NAMES
        .iter()
        .find(|known| known.eq_ignore_ascii_case(&name))
        .map_or(name, |known| (*known).to_owned())
}

fn host_header_of(url: &str) -> Option<String> {
    let url = Url::parse(url).ok()?;
    let host = url.host_str()?;
    Some(match url.port() {
        Some(port) => format!("{host}:{port}"),
        None => host.to_owned(),
    })
}
