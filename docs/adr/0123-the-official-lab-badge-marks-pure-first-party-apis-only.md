---
status: accepted
areas: [catalog, upstream]
---
# The Official Lab badge marks pure first-party APIs only

Operators need to tell a Provider that is the AI lab itself from one that resells, hosts or aggregates another lab's models. We mark a Provider as an Official Lab only when the company operating it created every Upstream Model it serves: OpenAI, Anthropic, DeepSeek, Z.ai API, Google Gemini, Moonshot, MiniMax API, Meta AI and Xiaomi MiMo. The flag is shipped by the Catalog and is read-only in the dashboard, because it records a fact about the vendor rather than a live check like Verified. It is separate from Verified and from any billing model: a lab's subscription Provider does not get it.

We rejected marking hybrid platforms such as Alibaba Model Studio, BytePlus and Tencent TokenHub. Each is the official API for models its parent created, but each also serves other labs' models, so a Provider-level badge there would vouch for a model the parent did not make. We also rejected a per-Upstream-Model badge for now, which would mark Qwen, Doubao, Hy4 and Nova on mixed platforms; it is the more precise model and can be added later without changing this flag's meaning. A per-model badge was left out because the first version only needs to answer "is this Provider an official lab or a reseller?", and a Provider-level flag keeps that answer visible while scanning the Providers page.
