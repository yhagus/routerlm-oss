//! The gateway's version and the User-Agent it sends upstream, the counterpart
//! of `src/libs/models/gateway-version.ts`. The crate version is bumped with
//! both `package.json` files at each release (ADR 0114), so it is the same
//! version Nest reads from `package.json`.

pub(crate) const GATEWAY_USER_AGENT: &str = concat!("routerlm/", env!("CARGO_PKG_VERSION"));
