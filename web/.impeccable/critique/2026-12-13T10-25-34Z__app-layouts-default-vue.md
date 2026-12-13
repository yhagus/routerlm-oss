---
target: Sidebar in workspace mode
total_score: 22
max_score: 40
na_heuristics: 
p0_count: 0
p1_count: 2
target_identity: "file:/Users/bagusvnt/www/side-hustle/lobak-group/routerlm-oss/web/app/layouts/default.vue"
target_fingerprint: "sha256:bdddd44dee0352ee2305f6b31f637a62ce2a422e7f8efb5152dbab58bb7cf5e1"
target_path: /Users/bagusvnt/www/side-hustle/lobak-group/routerlm-oss/web/app/layouts/default.vue
timestamp: 2026-12-13T10-25-34Z
slug: app-layouts-default-vue
closed: true
---
Method: dual-agent (A: Bernoulli · B: Schrodinger)

# Workspace sidebar
Usability 22/40, technical health 12/20, both Acceptable. Integrity fails because identifying a workspace and switching it are separated. The router-specific navigation groups, active row, scoped routes, signed-in footer and 44px phone links are worth keeping. The header feels crowded because the logo, owner, return link and first group all compete. In the 320×844 capture, long email wraps over three lines and Overview starts at about y=265. Both Access links begin offscreen.

|Heuristic|/4|Observation|
|---|---:|---|
|Status|3|Active row visible, owner scrolls away|
|Real world|3|Familiar groups, awkward Workspace of|
|Control|2|Keyboard exit missing|
|Consistency|2|Exit looks like peer navigation|
|Prevention|2|Identity lost on scroll|
|Recognition|2|Mid-word wrapping|
|Efficiency|2|Switcher outside drawer|
|Minimalism|1|Three email placements, two returns|
|Recovery|3|Clear path back|
|Help|2|Explanation obscured by drawer|

Technical scores out of four. Accessibility 2, performance 3, theming 3, responsiveness 2, integrity 2. Zero detector findings across both Vue files.

## Priorities
- P1 $impeccable adapt — dashboard.css:241–261. Keep owner and close fixed, scroll navigation alone and reveal current link on open.
- P1 $impeccable harden — default.vue:78–134, dashboard.css:1703. Closed transform leaves focusable links. Manage focus, inert state, Escape, opener state and restoration.
- P2 $impeccable layout — dashboard.css:7235, users/[workspaceUserId].vue:43–49,76–89. Make the static owner the searchable switcher. Preserve domain and full email on demand.
- P2 $impeccable distill — default.vue:92–98, dashboard.css:309. Make Back to Users subordinate, remove duplicate desktop exit and excess gap.
- P2 $impeccable colorize — dashboard.css:303–307. Estimated light glass contrast 4.37:1 over paper. Verify actual pixels and use muted text token.
- P3 $impeccable optimize — default.vue:39–58. Suppress hidden waiting-count polling during workspace mode.

Moderate cognitive load from chunking, recall and disclosure. Alex must exit the drawer to switch users. Sam risks invisible keyboard stops. Casey loses account context on the way to API Keys. Confidence peaks at the selected row and falls as identity disappears.

Should the workspace name be the switcher? Should only the grouped destinations scroll?
