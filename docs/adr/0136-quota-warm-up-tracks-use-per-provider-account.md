---
status: accepted
areas: [quota-meters, inference, usage, upstream, web]
---
# Quota Warm-up tracks use per Provider Account across restarts

A small request can start a five-hour window while the Provider still reports 100% remaining. The latest Quota Meter alone (ADR 0010) cannot tell us whether to send another request. We keep the cycle and attempt count across restarts and treat positive Cost on the Provider Account since recovery as evidence of use across models, except for models known to consume only the weekly allowance. A manual warm-up follows the same rules.

## Cycle and eligibility

Quota Warm-up is off by default. A Provider Account using the OpenAI Codex, MiniMax M Plan or Kimi Code quota reader can have one schedule and one chat Upstream Model. Both modes require a fresh, successful reading of the finite, unscoped `5h` meter at 100%. Use the Provider's reset time and confirmed recovery to identify the next cycle. On first activation, check the preceding five hours if the cycle start is unknown.

Once the previous cycle's reported reset time has passed, a fresh reading of 100% confirms recovery even if the meter never visibly dropped. Crossing the same reset boundary twice cannot open another cycle. Skip and warn if the reset time is missing or invalid. The first-activation lookback applies only when the cycle start is unknown and the reported reset time is valid.

- Scheduled checks the account at one or more daily times in a chosen time zone. It refreshes quota before sending and skips missed times.
- On Recovery uses the existing quota reader, prioritizing reads at reset. It evaluates the account immediately on activation, confirmed recovery and restart.

A Usage Reset spent by an operator starts a new cycle once a reading confirms full recovery. On Recovery evaluates it immediately and Scheduled waits for the next time. Warm-up never spends a Usage Reset.

Skip disabled Providers, accounts and models, busy accounts, accounts in Cooldown or Exhausted, exhausted weekly allowances and Providers blocked by Terms Risk settings. Recheck eligibility and account use before each send. A skipped check consumes no attempt. For a busy account, On Recovery checks again at the next quota reading and Scheduled waits for the next scheduled time.

Exclude weekly-only models from selection and from evidence of five-hour use. For example, the Catalog identifies MiniMax-M4 as weekly-only on Go, Explore and Build. Exclude models known to be outside the Plan even when the operator allows out-of-plan spending. Unknown Plan Coverage remains eligible under ADR 0097, so coverage cannot be guaranteed.

## Admission and retries

Client requests take priority. A warm-up takes a Provider Account slot only when the account is idle. Unlike a client request under ADR 0103, it never queues and skips the send if the gateway cannot establish that the account is idle. Coordinate admission across replicas so only one worker can send for an account at a time. Duplicate jobs, edits and toggling the feature preserve the cycle's progress.

All triggers share three sends per cycle. Retry successes with complete usage and zero Cost, 5xx responses and timeouts after one minute and then five minutes. A timeout or 5xx without usage data is eligible for retry because the outcome is uncertain. Refresh quota and check account use before each retry. Cancel the retry if the meter has dropped below 100% or a qualifying request incurred positive Cost.

Respect Cooldown and Exhausted on 429. Stop and report 400, 401 and 403. Warm-up failures never disable the account or increment routing failure counters (ADR 0023). Quota readings still update Exhausted (ADR 0070).

## Accounting

Send `ping` only to the selected account and model, with no Fallback or tools, a 16-token output cap, low reasoning effort where supported and streaming only where required. Bypass both reads and writes of the Response Cache. A cached answer cannot start a Provider's window, and a warm-up answer must never serve a client request.

Record Quota Warm-up as a distinct, filterable Usage Log source in the account's Workspace. It uses no API Key and consumes no API Key Spend Limit.

Positive Cost counts even with incomplete token counts (ADR 0047) and closes the cycle even if the meter still reads 100%. For a successful HTTP response, stop and warn on unknown Cost or zero Cost with incomplete usage. Keep the latest evaluation time, outcome and reason per account so a skipped check can be explained without creating a Usage Log for a request that never ran.

## Dashboard

Edit the configuration in the Provider Account dialog or apply it to selected accounts of one Provider. Each account keeps its own settings. For enabled warm-ups show the mode, last success and next scheduled check or expected reset beside the meter. Warm up now bypasses only the schedule.

Default to the browser's time zone on creation and save the chosen IANA zone independently of future browser changes. Tenants manage their own accounts and Maintainers retain their existing Workspace access. Bulk edits stay within one Workspace and one Provider.
