---
target: Dashboard background and light and dark modes
total_score: 20
max_score: 28
na_heuristics: 5,9,10
p0_count: 0
p1_count: 1
target_identity: "file:/Users/bagusvnt/www/side-hustle/lobak-group/routerlm-oss/web/app/layouts/default.vue"
target_fingerprint: "sha256:9c791d73221ae17950d72f312d7284020ce7821c8c865038c4dd110f8b5ec94b"
target_path: /Users/bagusvnt/www/side-hustle/lobak-group/routerlm-oss/web/app/layouts/default.vue
timestamp: 2026-12-13T16-40-04Z
slug: app-layouts-default-vue
closed: true
---
Method: dual-agent (A: /root/design · B: /root/detector)

# Dashboard background and theme display

Keep paper gray with white panels and near-black with graphite. Soft shadows separate the light panels. Dark gutters give clearer grouping. Primary text exceeds 15:1 in each. The common shell suits operational scanning. Theme selection works by keyboard and touch, persists on reload and overrides system appearance.

|Heuristic|Score|Evidence|
|---|---|---|
|Status|3|Strong totals, subdued secondary labels|
|Real-world match|2|Wrong error color|
|Control|4|System, Light and Dark work|
|Consistency|3|Shared tonal roles|
|Prevention|n/a|Display review|
|Recognition|2|Three hidden link affordances|
|Efficiency|3|Long mobile summary|
|Minimalism|3|Quiet chrome|
|Recovery|n/a|Display review|
|Help|n/a|Display review|

Design 20/28 Good. Technical audit 14/20 Good. Accessibility 2, performance 3, theming 3, responsiveness 3, integrity 3. Coherent shell. Source detector clean, browser 39 light and 36 dark flags including intentional visually hidden chart tables and type advisories.

## Priority issues
- P1 ChartArea.vue lines 129–140 and 278–280. Upstream-only fixture with 15 failures and zero Gateway errors shows green spikes. Coincident SVG paths let Gateway overwrite Upstream. Skip zero-thickness segments in stacked lines. $impeccable harden
- P2 dashboard.css lines 37, 439, 771. Light keyboard focus about 1.7:1 and 11px breadcrumb 4.15:1. Target 3:1 focus and use muted text for 4.66:1. $impeccable colorize
- P2 dashboard.css line 1880. At 390px totals take 619px and charts start at 932px. Pair four totals and group the three links. $impeccable adapt
- P2 pages/index.vue lines 198–218. Three links resemble passive totals. Add persistent arrows. $impeccable polish

An on-call operator could chase the wrong error source. A keyboard user can lose focus against light paper. Small axis text has little contrast margin in light mode. Would a stronger ring alone suffice? Should mobile prioritize the first trend over the full list of totals?
