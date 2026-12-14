---
status: accepted
areas: [inference, settings, catalog]
---
# A Setting decides whether the gateway names itself upstream, and a Provider may name itself instead

Every upstream request carried `User-Agent: routerlm/<version>`, set by the transport and impossible to remove. A Provider whose own client is the only thing it accepts, such as Perch, had no way to say so, and the header also told every Provider that a gateway was in front of it.

We added the `identifyGatewayUpstream` Setting, on by default, which decides whether the transport sends the RouterLM User-Agent at all. A Provider's `fixedHeaders` can still override it, because the transport merges those after the gateway's own header, so a Provider that must present another client's identity names it in data rather than in code.

Off sends an empty `user-agent` rather than omitting it: undici substitutes `node` when the header is absent, which is a different falsehood.

## Considered Options

- A per-Provider flag only. Rejected: the decision applies to every Provider at once for an operator who does not want to advertise the gateway, and the per-Provider override already exists in `fixedHeaders`.
- Omitting the header when the Setting is off. Rejected: undici then sends `user-agent: node`.
- Stripping the header in the transport for terms-risk Providers automatically. Rejected: the operator decides, and tying the header to the Terms Risk flag would make a Provider's identity depend on a setting meant for something else.

## Consequences

- Turning the Setting off changes nothing for a Provider that names its own User-Agent in `fixedHeaders`.
- A Provider that needs a specific client identity records it in `fixedHeaders`, so the value is visible in the Catalog rather than buried in the transport.
