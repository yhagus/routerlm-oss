---
target: Settings page
total_score: 23
max_score: 40
na_heuristics: 
p0_count: 0
p1_count: 2
target_identity: "file:/Users/bagusvnt/www/side-hustle/lobak-group/routerlm-oss/web/app/pages/settings.vue"
target_fingerprint: "sha256:fd53d6fb31cc073f45e4e3f4a0260090f429519c8140e1c9976d58e78619fd6d"
target_path: /Users/bagusvnt/www/side-hustle/lobak-group/routerlm-oss/web/app/pages/settings.vue
timestamp: 2026-12-14T17-09-17Z
slug: app-pages-settings-vue
---
# Settings review
Operate mode. Existing local build at 1360 and 390 pixels with synthetic maintainer data, checked against source.

The deletion preview tells operators what they stand to lose. The page is less clear about when a change becomes live. Technical integrity passes for shared panels, named sections, local retries and domain-specific consequences. The detector flagged nothing.

| Nielsen heuristic | Score /4 | Evidence |
|---|---:|---|
| Status |2|Defaults dominate current state|
| Real world |3|Days and deletion counts are concrete|
| Control |2|Cancel can dismiss an active write|
| Consistency |2|Similar checkboxes commit differently|
| Prevention |3|Deletion preview, immediate capture|
| Recognition |2|Save scope must be inferred|
| Efficiency |2|Excess vertical travel|
| Minimalism |2|Repeated empty panel space|
| Recovery |3|Local retry|
| Help |2|Terms risk needs consequences earlier|

23/40. No P0 issues.
1. P1. A hurried maintainer may enable prompt capture expecting to save later. Label immediate changes alongside the checkbox and group staged fields with Save. See settings.vue lines 369–378 and EmailSettings.vue lines 109–113.
2. P1. During a pending write Cancel dismisses without cancelling. Show progress and prevent misleading dismissal during submission. See settings.vue lines 519–564.
3. P2. A mobile operator scrolls through blank space between fields and buttons. Use natural row heights on narrow screens and group related settings. See dashboard.css line 6693.
4. P2. A new maintainer needs the effect of allowing terms-risk providers before acting. Lead with current state and consequences.

Technical audit 14/20. Accessibility 3 for labeled controls with unclear pending feedback, performance 3 for independent loads with no timing benchmark, theming 3 for consistent shared styles with dark mode unverified, responsive 2 for equal-height waste, integrity 3 for consistent components with differing save behavior.
Can a maintainer tell which changes are live before leaving the page?
