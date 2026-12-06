---
status: accepted
areas: [api-keys, control-plane]
---
# A Model Allowance may add its Models to the key's Allowed Models, by opt-in

ADR 0116 requires a Model Allowance's Models to be listed in the key's Allowed Models already. To add a package to an existing key, an Integration has to call `UpdateKey`, which replaces the whole `allowed_model_ids` array, and then `CreateModelAllowance`. These are two calls that don't run together, and two workers editing the array can overwrite each other.

We decided that `CreateModelAllowance` and `UpdateModelAllowance` take an opt-in `add_to_allowed_models` flag, on both control-plane transports and in the dashboard's allowance form. When it is set, any of the Model Allowance's Models the key doesn't list yet are appended to its Allowed Models in the same transaction. They must still sit within the Integration's allowed Models. Without the flag, ADR 0116's rule holds unchanged.

- **Refused on a key allowed every Model.** A key that lists no Models and no Model Groups is allowed every Model (ADR 0063). Appending to it would quietly narrow the key to the package's Models. A key that lists only Model Groups is not refused: appending widens it by exactly the package's Models. The flag is refused with `409` over HTTP and `FAILED_PRECONDITION` over gRPC, the code ADR 0036 uses for a valid request against a key in the wrong state. The owner lists the key's Models first.
- **Only delete takes access away.** Models an update removes from a Model Allowance stay in Allowed Models, and now fall under the key's own limits. Deleting a Model Allowance still removes its Models (ADR 0116).
- **A swap is one update.** Changing a package's Models is a single `UpdateModelAllowance` with the flag. Its `spent` stays with it. A fresh package is either "set the Spend Limit to spent plus X" or a delete followed by a create.

## Considered Options

- Always add the Models on create, with no flag. Rejected: it reverses ADR 0116's "limits, never access" for every caller, and an empty list would still need a rule.
- Ignore the flag when the list is empty. Rejected: the Model Allowance would hold ids the key doesn't list, which breaks the delete rule of ADR 0116.
- A Replace RPC that swaps one Model Allowance for another in one call. Rejected: an update with the flag already covers the swap.
- An etag, or add/remove operations, on `allowed_model_ids`. Rejected for now: the flag removes the common reason to edit the array, and there is no demand for the rest.

## Consequences

- Amends ADR 0116: a Model Allowance can now bring its Models with it when asked to, though it still never grants them silently.
- An Integration that removes a Model from a package with an update and wants its access gone too must also remove it from Allowed Models.
