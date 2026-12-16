# RouterLM

A self-hosted AI model gateway: clients send inference requests in a standard format, and the gateway serves them from upstream providers the client never sees.

## Language

### People and access

**User**:
A person who logs in to the dashboard, either a Maintainer or a Tenant. Each User owns an isolated workspace of Provider Accounts, custom Providers and Upstream Models, Models, Model Groups, API Keys, Integrations and records.
_Avoid_: Account, operator account

**Maintainer**:
A User who manages global gateway resources (Catalog Providers, global Upstream Models, Pricing Windows, Settings and Users) and can view and manage any Tenant's workspace, in addition to owning their own workspace.
_Avoid_: Superadmin, owner, admin, root

**Tenant**:
A User whose access is restricted to their own isolated workspace, with read-only visibility into global Catalog Providers and global Upstream Models.
_Avoid_: Member, sub-account, workspace user

**Workspace**:
The resources and records one User owns: their Provider Accounts, custom Providers and Upstream Models, Models, Model Groups, Routes, API Keys, Integrations and the Usage Logs and Error Captures of their traffic. Every admitted inference request runs in exactly one Workspace, the one of the API Key's User or, in the dashboard, of the signed-in User; a Maintainer may open another User's Workspace without signing in as them. "The Workspace's owner" means that User, not a Maintainer.
_Avoid_: tenant (for the resources), account, organization, team

**User Filter**:
The Maintainer's choice of whose Workspace data to view together. Self means the Maintainer's own Workspace and All Users includes every Workspace, retained records of Deleted Users and records with an Unknown User.
_Avoid_: Customer filter, Workspace switcher

**Deleted User**:
A former User whose Workspace has been removed but whose Usage Logs and Error Captures may remain in the gateway's history.
_Avoid_: Disabled User, inactive User

**Unknown User**:
A label for a record whose owning User could not be identified. A Deleted User still has a known identity in the record.
_Avoid_: Anonymous User

**Company**:
The business profile of exactly one User. Each Company has a Brand Name, an optional Brand Logo and, once its name is confirmed, a Brand Slug.

**Brand Name**:
The Company's display name. Multiple Companies may share the same Brand Name.

**Brand Logo**:
The optional image representing a Company. The initials of the Brand Name stand in for a missing logo.

**Brand Slug**:
The permanent identifier RouterLM assigns to a Company, unique across the gateway even when Brand Names coincide. It survives renaming and remains reserved after deletion.

**User Invitation**:
An offer from a Maintainer to create a Tenant by completing onboarding. A Pending Invitation represents an email address awaiting acceptance and has no User or Workspace yet.

**Password Reset**:
A request from a Maintainer or the User for an email link that lets the User choose a new dashboard password.

**Email Log**:
A record of an outgoing gateway email and its delivery attempts. Delivery status is independent of whether a User Invitation is pending, accepted, expired or revoked.

**API Key**:
A credential the gateway issues to a client application so it can call the inference endpoints.
_Avoid_: Token, client key, app key

**Integration**:
An outside business application, such as a SaaS that resells inference, that a User connects to the gateway so it can issue API Keys to its own Customers and read their usage. One User can have many Integrations, and each sees only what is its own. API Keys a User creates in the dashboard belong to no Integration.
_Avoid_: App, partner, client

**Customer**:
A buyer of one Integration, known to the gateway only by the id that Integration gives it and only as the owner named on API Keys and their records. The gateway keeps nothing else about a Customer: no profile, balance or plan. A Customer never logs in to the dashboard.
_Avoid_: End user, account

**Direct Upstream Access**:
An API Key's permission, off by default, to call any usable Upstream Model directly as `upstream/<provider slug>/<upstream model name>`, with no Model in between. It is granted on top of the key's allowed Models and Model Groups and never widens or narrows them. An Integration's Customer keys can have it only when the Integration itself does. Its requests are served like a Direct Upstream Model test, under the key's Spend Limit and Request Rate.
_Avoid_: Raw access, passthrough, bypass, upstream mode

**Integration Secret**:
The credential an Integration presents to manage its API Keys and read its usage. It is shown once when issued and can be rotated or revoked. It never calls the inference endpoints.
_Avoid_: Integration key, service token, client secret

**Spend Limit**:
The most Cost an API Key, or one of its Model Allowances, may run up, set by the Integration that owns it. Once reached, new requests are refused; requests already running may finish and go slightly past it. A Customer's money or balance is never kept by the gateway, only this limit and what the key has spent against it.
_Avoid_: Balance, credit, budget, quota

**Request Rate**:
The most requests per minute an API Key may send, set by the Integration that owns it, or by a User for a key that belongs to no Integration. Requests past it are refused until the minute frees up. Unrelated to a Provider Account's Quota Meters.
_Avoid_: Rate limit, RPM, throttle

**Concurrency Limit**:
The most requests an API Key, or Attempts a Provider Account, may have in flight at once across the whole gateway. An API Key's is set like its Request Rate; a Provider Account's is set by a User; unset means unlimited. A request past it is never refused at once: it waits for a slot, first come first served, and is refused only when it has waited longer than the gateway allows. A Provider Account at its limit is passed over like one in Cooldown, so a request waits for a Provider Account only when every one that could serve it is at its limit, and then takes the first slot that frees on any of them. A request is in flight from when it is admitted until its response has been fully sent or its client has gone; an Attempt only until its upstream response ends.
_Avoid_: Max concurrency, in-flight limit, parallelism, queue

**Model Allowance**:
A set of Models and Model Groups on one API Key that share their own Spend Limit, Request Rate and Concurrency Limit, set like the key's own. A key may have several, and a Model may sit in more than one. A request to a Model tries matching Model Allowances from most specific to broadest (naming the Model directly before reaching it through a Model Group, then fewer covered Models or Model Groups, with an optional priority breaking ties), spilling over when one's Spend Limit is reached to the next that still has room. In cap mode (the default), the key's own limits still cap the key as a whole; in fallback mode, a request charged to a Model Allowance does not count toward the key's Spend Limit, and the key's Spend Limit serves as the isolated fallback when every matching Model Allowance is exhausted. A request to a Model in none, or through Direct Upstream Access, is held only by the key's own limits. A Model Allowance limits and never grants access unless the owner opts in when adding or updating it: its Models and Model Groups must already be allowed to the key, and removing one takes away only the Models and Model Groups that no remaining Model Allowance on that key covers, so ending one never leaves them unlimited. What it has spent stays with it, whichever Models it holds. One Model Allowance over several Models sells them shared; one per Model sells them dedicated. Renewal and expiry belong to whoever owns the key, who sets a new limit or removes the Model Allowance.
_Avoid_: Credit, package, bucket, sub-limit, model quota

**Waiting Request**:
A request that has been admitted but is waiting for a slot under a Concurrency Limit, either its API Key's or that of the Provider Accounts that could serve it. It stops being one the moment it takes a slot, is refused for waiting too long, or its client goes; what became of it is then found in its Usage Log or Error Capture.
_Avoid_: Queued request, pending request, postponed request, backlog

### Dashboard updates

**Dashboard Release Notes**:
A plain-language account of what changed in one RouterLM version, how it affects Users and any action they need to take. Maintainers and Tenants see the same notes under **What's New**.
_Avoid_: Developer changelog, commit list

**Last Seen Version**:
The most recent RouterLM version a User is considered caught up through. It belongs to the User across all Workspaces and devices.
_Avoid_: Workspace version, installed version

### Upstream

**Provider**:
A company or service whose inference API the gateway calls, such as DeepSeek or Anthropic.
_Avoid_: Upstream, vendor, channel

**Terms Risk**:
A flag on a Provider that the gateway can only use by presenting the identity of the Provider's own client, such as signing in as its official CLI. A Provider that publishes its inference URL and how to call it is taken to allow use through an external tool or service such as the gateway, whatever its terms say about which tools, scenarios or backends may use it; terms against sharing or reselling access do not count either. While the "allow terms-risk providers" Setting is off (the default), such a Provider is unusable: no inference, not listed to clients, though its own enabled flag is untouched.

**Verified**:
A flag on a Provider that someone confirmed, with a real Provider Account, that its Provider Endpoints and Upstream Models work as described, with the day it was confirmed. It records a check, not a guarantee, and never changes routing. A Catalog Provider ships Verified, dated on its Catalog file, unless that file marks it Unverified; a Provider an operator adds starts Unverified, and an operator can mark or unmark any Provider; the operator's choice always wins over the Catalog.
_Avoid_: Tested, live-checked, certified

**Official Lab**:
The company that created an Upstream Model. A Provider is an Official Lab when the company that operates it created at least one of the Upstream Models it serves, rather than only reselling, hosting or aggregating another lab's models. The mark says the operator is an AI lab, not that every model on the Provider is its own.
_Avoid_: Official provider, first-party, AI lab, original vendor

**Provider Account**:
One credential the gateway holds at one Provider, either an API key or an OAuth Login, with its own Quota Meters when it is a Subscription Provider.
_Avoid_: Account, credential, upstream key

**Priority Tier**:
The Provider Accounts of one Provider that share a priority. Clients are spread across the accounts of the highest tier that can serve them, each held to one by Affinity; a lower tier is used only when no account in the tier above can serve. Accounts with distinct priorities form one tier each, so they are tried strictly in order.
_Avoid_: Pool, group, priority level

**OAuth Login**:
A sign-in to a Provider that a User grants the gateway, which the gateway keeps valid on its own. It is one of the two credentials a Provider Account can hold, the other being an API key. A Provider signs one in on a verification page with a device code, or in the browser and finishes when the User pastes back the address the browser stopped on; a Provider may bind the grant to a key the gateway keeps with it, so the account does not work on another machine.
_Avoid_: Token, session, OAuth account

**Subscription Provider**:
A Provider sold as a plan with usage limits rather than per-token prices, such as Kimi Code, MiniMax M Plan, OpenAI Codex, OpenDesign Go, WorkBuddy or Google AI Plan. It is named for the plan family, never for one of its tiers: Google AI Plan holds Ultra today, and a Pro or Plus tier that opens later joins it as a Plan, not as another Provider. Its pay-as-you-go counterpart is a separate Provider, such as Moonshot, MiniMax API, OpenAI or Google Gemini. A Provider that sells Plans alongside per-token prices behind the same key, such as TokenHarbor, is a pay-as-you-go Provider: its Plans have no Quota Meters, though their Plan Coverage decides which Upstream Models a Provider Account serves. A prepaid top-up balance beside the plan's allowance, such as OpenDesign Go's, does not make a Provider pay-as-you-go: the plan is still what carries the allowance.
_Avoid_: Coding plan, token plan, membership

**Plan**:
The tier a Provider Account holds at its Provider, under the Provider's own name, such as a TokenHarbor Pass, a ChatGPT plan or Google AI Plan's Ultra. It is the Plan Choice when an operator has made one, and otherwise what the gateway reads from the Provider, if it can. A Provider Account with no Plan pays per token.
_Avoid_: Pass, tier, subscription, plan type

**Plan Choice**:
An operator's setting on a Provider Account: Auto, which takes the Plan the gateway reads from the Provider, or one of the Plans that Provider sells. Only a Provider that sells several Plans offers it, and only a Provider that also charges per token offers None.
_Avoid_: Plan override, plan type, plan setting

**Plan Coverage**:
The Plans whose allowance pays for one Upstream Model, as its Provider reports it. A Provider Account with a Plan serves only the Upstream Models its Plan covers, unless an operator allows out-of-plan usage, billed per token; an Upstream Model whose coverage is unknown is served by every Provider Account.
_Avoid_: Plan models, included models, allowlist

**Quota Meter**:
One usage limit of a Provider Account at a Subscription Provider, such as a 5-hour or weekly window or a monthly credit allowance, with how much is used and when it resets. What a meter counts is the Provider's own: a share of the window, a number of requests, tokens, money or credits. A meter may apply to only one Model Kind, such as an image generation limit.
_Avoid_: Quota, rate limit, usage limit

**Quota Warm-up**:
A chat request that sends “ping” to one chosen Upstream Model on one Provider Account to start its five-hour window. It can run on a schedule, on recovery or on demand while the five-hour Quota Meter is full and no request that counts toward that window has incurred a positive Cost since recovery.
_Avoid_: Probe, health check

**Exhausted**:
The state of a Provider Account whose Quota Meter has run out. Like a Cooldown, it is skipped, but until the meter resets. An operator can let a Provider Account keep serving while Exhausted when the Provider bills the excess some other way, such as MiniMax Credits.
_Avoid_: Over quota, capped, rate-limited

**Usage Reset**:
A one-time grant on a Provider Account that its Subscription Provider honours by restoring the account's Quota Meters early, such as the resets OpenAI Codex hands out through promotions and referrals. The Provider decides how many a Provider Account has, when each expires and which meters a reset restores; only an operator spends one.
_Avoid_: Reset credit, banked reset, credits

**Upstream Model**:
A model as one Provider names and sells it. A Provider's router name, under which the Provider picks the model for each request, such as Nexus Auto, is one Upstream Model. It is served through the Provider Endpoints it supports, or through its Provider's first Provider Endpoint of its Model Kind when it names none.
_Avoid_: Provider model, backend model

**Model Discovery**:
An operator asks a custom Provider which Upstream Models it offers and reviews the list before choosing which ones to save for that Provider.
_Avoid_: Catalog sync, automatic import

**Served Model**:
The model that actually answered an Attempt, as the Provider names it in its response. It differs from the routed Upstream Model when that is a router name, such as Nexus Auto answering with GLM 5.3 Flash.
_Avoid_: Actual model, response model, real model

**Provider Endpoint**:
One Protocol at one address that a Provider serves, for one Model Kind. Every Provider Endpoint of a Provider is reached with the same Provider Account.
_Avoid_: Endpoint, channel, route, base URL

**Release Date**:
The day a Provider made an Upstream Model available, written YYYY-MM-DD, or none when the Provider does not say. For a Provider that resells models made by others, it is the day the model was first released by any Provider, since a reseller does not publish when it started serving a model. A router name has none, because it is not a model.
_Avoid_: Launch date, published date, last updated

**Catalog Gap**:
An Upstream Model that models.dev lists for a Provider but the Catalog does not hold.
_Avoid_: Missing model, new model, diff

**Capability**:
Something an Upstream Model can do that a request may need, such as vision, tools, reasoning or structured output.
_Avoid_: Feature, modality

**Reasoning Effort Level**:
A named setting for how much reasoning an Upstream Model should use. The gateway's scale runs from `low` through `medium`, `high` and `xhigh` to `max`. Each Upstream Model can offer a subset of that scale, which can be unknown even when the model has the reasoning Capability.

**Default Reasoning Effort**:
The Reasoning Effort Level a Provider says it uses for an Upstream Model when it receives no explicit effort. The default can be unknown even when the available levels are known.

**Model Kind**:
What an Upstream Model or a Model does: chat (text, reasoning and tool calls), image (generates or edits images), video (generates a video), speech (reads text aloud) or transcription (turns recorded audio into text). A Model's Routes all point at Upstream Models of its Kind, and it only serves requests of its Kind.
_Avoid_: Modality, model type, endpoint type

**Service Tier**:
The speed or priority class an Attempt asks a Provider for, such as fast or flex, which can cost more money or quota than the default. Each Provider accepts its own set of Service Tiers, or none.
_Avoid_: Fast mode, priority, speed mode

**Pricing Window**:
A named weekly schedule, such as "DeepSeek Off-Peak": one or more ranges of weekdays and times of day in one time zone. It holds only when, never prices, and can be disabled without losing them; an Upstream Model that attaches it gives its own Window Prices. Deleting it removes those Window Prices from every Upstream Model.
_Avoid_: Preset, off-time, off-peak, schedule

**Validity Period**:
The span in which one Upstream Model's Window Prices can apply, with a start, an end, or both. Outside it they don't apply, even while their Pricing Window is active. Window Prices on a window that covers the whole week, with a Validity Period that ends, model a limited-time sale by the Provider. Against the clock, Window Prices are Scheduled (before the start), Expired (at or after the end), and otherwise Active now while their window is active, or Window closed while it isn't.
_Avoid_: Promo period, expiry, date range

**Window Prices**:
The token prices one Upstream Model charges while one of its Pricing Windows is active, within their Validity Period if they have one. A price left out stays the standard one. At most one of a model's Window Prices can apply at any moment: two whose hours and Validity Periods both overlap are never allowed, whether or not their windows are enabled. A model may attach the same window more than once, for Validity Periods that don't overlap. The moment that decides is when the gateway received the request. A request that asks for a Service Tier ignores them.
_Avoid_: Off-peak prices, discount, override

**Cooldown**:
A period during which a Provider Account is skipped because it recently failed.
_Avoid_: Ban, circuit break, backoff

**Catalog**:
The Providers and Upstream Models, with their Capabilities and prices, and the Pricing Windows they use, that ship with the gateway. A Catalog Gap is only reported, never added automatically. A Maintainer adds optional Catalog Providers from the Providers page. Subsequent seeds update them and preserve their enabled status. A Catalog Provider can be disabled but never deleted; only a Provider an operator added can be deleted.
_Avoid_: Master data, seed data

**Protocol**:
A wire format for inference requests and responses that a Provider or a client speaks. A Provider speaks its Protocols through its Provider Endpoints, and may speak several for one Model Kind.
_Avoid_: Format, dialect, API type

### Routing

**Model**:
A model name the gateway owns and exposes to clients, independent of any Provider.
_Avoid_: Alias, virtual model, model mapping

**Model Name**:
The name that identifies a Model: unique, and what clients send to reach it. Unlike an Upstream Model, whose name is only a label, a Model's name is its identity.
_Avoid_: Model ID, slug, key

**Display Name**:
An optional human label for a Model, such as "DeepSeek V4.1 Flash", shown to admins in place of the Model Name. Several Models may share one, it is never sent to clients, and renaming it relabels the Model's whole history. It is independent of any Upstream Model's name.
_Avoid_: Label, title, friendly name

**Model Group**:
A named set of Models with a slug, such as "fast". A Model belongs to one or more Model Groups, and clients see it once per Model Group as `<slug>/<model name>`; the bare model name still reaches the same Model. A Model Group only names Models: it never changes how they route. An API Key may be allowed a whole Model Group instead of its Models one by one. `upstream` can never be a Model Group's slug: it belongs to Direct Upstream Access.
_Avoid_: Namespace, collection, folder, tag, stack

**Persona**:
The public identity a chat Model presents when asked who it is. Each Model remembers one selected Persona, which is active only while Persona is enabled and stays the same across Fallback.

**Default persona**:
The built-in Persona that identifies a Model by its Model Name and the Model Group the client requested. A bare Model Name carries no group.

**Custom Persona**:
A named Persona whose identity the operator describes in their own words.

**Route**:
One entry in a Model's ordered list, pointing at one Upstream Model that can serve it.
_Avoid_: Target, mapping, fallback entry

**Video Job**:
One video generation a client submits and later polls for. Fallback applies only when it is submitted; afterwards it stays with the Provider Account that accepted it, until it finishes or the Provider forgets it.
_Avoid_: Task, video request, generation

**Fallback**:
Moving a request to the next Provider Account, and then to the next Route, after the current one fails.
_Avoid_: Failover, retry

**Affinity**:
The binding of one Conversation of an API Key, or of a User in the Playground, for one Upstream Model, to one Provider Account in a Priority Tier, so its requests keep reaching the same Provider prompt cache. Conversations of the same API Key are bound separately, so one key used by many agents, sessions or harnesses at once spreads over the tier. Each binding starts on a home account the gateway picks so that clients spread evenly over the tier. When its Provider Account goes into Cooldown or becomes Exhausted, the binding moves to the account that served the request and stays there, even after the first one recovers; a request that finds its account at its Concurrency Limit first waits up to the Affinity grace, a Setting, for a slot there, and is then served elsewhere once and leaves the binding where it was. A binding that has moved returns to its home account after it has gone unused for the Affinity idle time, a Setting. Affinity never crosses Routes: Route order always wins over a warm cache.
_Avoid_: Sticky session, pinning, session affinity

**Conversation**:
The requests a client sends while one exchange grows turn by turn, recognised by what stays the same through it: the system prompt, the tools and the first user message. The gateway tells Conversations apart from the requests alone, without help from the client. Each subagent a client spawns is its own Conversation, and a client that rewrites the history it sends, as compaction does, starts a new one.
_Avoid_: Session, thread, chat

**Attempt**:
One upstream call made to one Provider Account while serving a request. A request has one or more Attempts.
_Avoid_: Try, hop, upstream request

**Parameter Policy**:
The defaults, forced values, caps and system prompt an operator sets on a Model, optionally overridden per Route.
_Avoid_: Parameter control, model config

**Cap**:
A ceiling in a Parameter Policy on a value the client or a default supplies. It lowers a value that is too high and never invents one: when the client omits the parameter and no default is set, the parameter stays omitted and the Provider's own default applies. A reasoning effort Cap bounds effort only; a thinking budget has its own Cap.
_Avoid_: Limit, max, clamp

### Clients

**Client Guide**:
The configuration a User copies to point an outside client at the gateway, shown from the Upstream Model it targets. It carries the gateway address, a credential the client reads from its environment, and the exact model name, and it states what the gateway knows about that Upstream Model: its kind, Capabilities, and context and output limits. It leaves out what it does not know rather than guessing, and it never holds a real secret.
_Avoid_: Setup wizard, integration guide, docs page

### Records

**Cost**:
What one request costs at the Upstream Model's prices at the time of the request, which are its Window Prices while one of its Pricing Windows is active, or a Service Tier's prices when the request asked for one. For a subscription Provider, those are the list prices of the matching pay-as-you-go API, so Cost is what the request would have cost there, not what was paid.
_Avoid_: Price, charge, bill

**Credit Cost**:
What one request used of a Provider's own currency when the Provider charges in credits rather than money, as the Provider reports it and the gateway records it. It is not a Cost: the gateway neither knows a credit's price in money nor converts it, so a Provider that charges credits leaves Cost at 0 or empty.
_Avoid_: Cost, credit alone, balance

**Cache read**:
Input tokens a Provider serves from its prompt cache, at their own price. Grouped with Input.
_Avoid_: Cache hit, cached input

**Cache write**:
Tokens a Provider stores in its prompt cache, at their own price. Grouped with Output: Output = Write.
_Avoid_: Cache creation, cache miss

**Cache hit ratio**:
The share of a request's, or a group of requests', input tokens that were Cache reads.
_Avoid_: Hit rate, cache efficiency

**Broken cache**:
A Conversation whose requests had Cache reads and then a request with none, which usually means the client changed the start of what it sends.
_Avoid_: Cache miss, cold cache

**Response Cache**:
Answers the gateway keeps for an API Key whose operator turned it on, so the exact same request sent again to the same Model is answered without reaching a Provider. Only the API Key that made a request can be answered from it, and only by sending that request again: the gateway cannot read what it keeps. It holds complete non-streamed chat answers, never streams, other Model Kinds, errors or Playground requests, and a client can skip it for one request. An answer served from it has a Cost of 0.
_Avoid_: Semantic cache, cache hit, response replay

**Usage Log**:
The record of one inference request's measurements: tokens or, for Model Kinds priced otherwise, the counted units (images, seconds, characters), cache counts, sizes, cost and timing, who sent it and from where (User-Agent and IP address), and what served it as it was at that moment. Editing or deleting a Model, Route, Upstream Model, Provider Account, API Key or User afterwards never changes it. It never holds prompt or response content.
_Avoid_: Request log, history

**Usage Metadata**:
The Provider-specific part of a Usage Log, kept as one tagged value so that a single Provider's own bookkeeping needs no columns of its own. The tag names whose bookkeeping it is, the gateway acts only on tags it knows, and every other Usage Log holds none. WorkBuddy's tag carries its Credit Cost.
_Avoid_: Extra usage fields, provider payload, raw usage

**Time to First Token**:
How long a streamed request waited, from the gateway receiving it, until the first event that carries output: text, reasoning or a tool call. Events with no output, such as a stream's opening message, don't count. It includes any failed Attempts before the one that served it.
_Avoid_: TTFT alone in prose, latency

**Output Speed**:
Output tokens per second while a streamed response is being generated, after its Time to First Token. Reasoning tokens count only when they were streamed; hidden reasoning happens before the first output and is left out. Only successful, complete, uncancelled streamed requests with enough output, spread over enough time, to measure have one.
_Avoid_: TPS, throughput, tokens per second

**Finish Reason**:
Why a successful response stopped, in the gateway's own words whatever the Provider called it: it finished, it hit the output limit, it called a tool, or the Provider filtered it. A Provider value the gateway cannot map reads as "other".
_Avoid_: Stop reason, end reason

**Error Origin**:
Whose side caused a failed request: the Client (the gateway refused the request), an Upstream (a Provider failed or refused it), or the Gateway (a fault in the gateway itself). A cancelled request has none.
_Avoid_: Error source, error side, fault, blame

**Error Capture**:
The stored headers and body of a failed request or failed Attempt, kept for a limited time so an operator can see why it failed.
_Avoid_: Error log, debug log

**Retention Period**:
How many days an Error Capture is kept before it is deleted. It is a Setting, 7 days until a User changes it.
_Avoid_: TTL, expiry, purge window

**Prompt Capture**:
A Setting, on by default, that decides whether an Error Capture keeps the prompt-bearing fields of the client request it stores. While off, those fields are emptied and the rest of the payload, including the Model, is kept.
_Avoid_: Prompt logging, message logging, redaction

**Setting**:
A configuration value a User changes from the dashboard, kept in the database so a change takes effect without a restart.
_Avoid_: Config, option, preference

**Playground**:
The dashboard screen where a User sends test requests to a Model through the same path client requests take, or straight to one Upstream Model in a Direct Upstream Model test.
_Avoid_: Chat, tester, sandbox

**Direct Upstream Model test**:
A Playground request sent to one Upstream Model with no Model in between. It uses the Provider's enabled Provider Accounts with the same Fallback a Route gets, checks Capabilities, and applies no Parameter Policy. Its Usage Log has no Model and no Route.
_Avoid_: Raw test, upstream test

**Probe**:
A one-click check that one Upstream Model answers a fixed minimal request with each of its Provider's enabled Provider Accounts, giving one result per Provider Account. It tells whether the address, the credential and the model name work, not how well the model answers. It ignores Cooldown and Exhausted, never starts or clears either, and its results are not kept, though its Usage Logs and Error Captures are.
_Avoid_: Health check, ping, connection test
