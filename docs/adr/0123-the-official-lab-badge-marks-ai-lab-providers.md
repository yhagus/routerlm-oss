---
status: accepted
areas: [catalog, upstream]
---
# The Official Lab badge marks Providers run by an AI lab

Operators need to tell a Provider that is an AI lab from one that only resells, hosts or aggregates another lab's models. We mark a Provider as an Official Lab when the company operating it created at least one of the Upstream Models it serves: OpenAI, Anthropic, DeepSeek, Z.ai API, Google Gemini, Moonshot, MiniMax API, Meta AI, Xiaomi MiMo, Alibaba Model Studio, BytePlus, Tencent TokenHub API, xAI, Mistral AI, Sakana AI, StepFun and NVIDIA. Several of them also carry other labs' models, so the badge says the operator is a lab, not that every model on the Provider is its own. The flag is shipped by the Catalog and is read-only in the dashboard, because it records a fact about the vendor rather than a live check like Verified. It is separate from Verified and from any billing model: a lab's subscription Provider does not get it.

We count a Provider whose operator's own models anchor it and whose API is that operator's official surface for them. Alibaba Model Studio, BytePlus and Tencent TokenHub API qualify as the official Qwen, Doubao and Hunyuan APIs, even though each also carries other labs' models. Amazon Bedrock does not: it is AWS's multi-vendor marketplace rather than the Amazon model API, even though it carries Amazon's own Ergo. Pure resellers, inference hosts and subscription plans do not qualify either.

NVIDIA's hosted NIM API counts even though about half the chat models it serves come from other labs: Nemotron is the platform's reference model and the API is NVIDIA's own surface for it, where Bedrock's catalogue and purpose are other labs' models and AWS's own are incidental to it. Nous Research's Portal does not, despite the company being a lab that trains Hermes: every Hermes id it lists is retired, so it serves only other labs' models and fails the first test. An abliterated or post-trained derivative is the operator's own model only when the operator made the checkpoint, so a host selling someone else's abliteration stays unflagged.

We also rejected a per-Upstream-Model badge for now, which would mark Qwen, Seed, Hy4 and Nova on mixed platforms; it is the more precise model and can be added later without changing this flag's meaning. A per-model badge was left out because the first version only needs to answer "is this Provider an AI lab or a reseller?", and a Provider-level flag keeps that answer visible while scanning the Providers page.
