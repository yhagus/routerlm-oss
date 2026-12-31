---
version: 1
slug: "app-pages-index-vue"
primary_target: "app/pages/index.vue"
related_targets: ["app/app.vue","app/pages/providers/index.vue","app/pages/usage/index.vue","app/pages/api-keys.vue"]
---

# Overview

## Job and audience
Platform operators check gateway health over a selected time range and decide which requests to investigate.

## Outcome and proof
Operators can compare request volume, cost, cache hit rate and error rate. The totals and charts share the same time range. Error counts and rates distinguish client, upstream and gateway failures.

## Selected direction
Inherit the RouterLM operations console shell. Lead with the totals band, then show trends in the chart panels.

## Scope and boundaries
Use the Overview response for totals and chart buckets. Keep the breakdown by error origin consistent with Usage. Do not infer alert thresholds or service guarantees.

## States and ranges
Cover loading, failed requests for data, no traffic and high-volume ranges. The empty state offers setup guidance. Keep zero values distinct from pending values.

## Interaction and layout
Keep the time range visible. Link each error origin to failed requests in Usage with the current range and workspace preserved. Show exact values in chart tooltips and allow operators to toggle error series.
