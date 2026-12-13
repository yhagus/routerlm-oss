---
target: Users and all its depths
total_score: 23
max_score: 40
na_heuristics: 
p0_count: 0
p1_count: 7
target_identity: "file:/Users/bagusvnt/www/side-hustle/lobak-group/routerlm-oss/web/app/pages/users/index.vue"
target_fingerprint: "sha256:bf7f510e21fbc6357f4101bb48b87f66603a33cb19fa76c4b940dd560011ac70"
target_path: /Users/bagusvnt/www/side-hustle/lobak-group/routerlm-oss/web/app/pages/users/index.vue
timestamp: 2026-12-13T10-11-55Z
slug: app-pages-users-index-vue
closed: true
---
Method: dual-agent (A: Gauss · B: Dirac)

# Users and nested workspaces
Design 23/40, technical audit 12/20. Both Acceptable. 0 P0, 7 P1, 3 P2, 0 P3.

RouterLM’s quiet directory and scoped workspace switcher fit gateway operations. Implementation integrity fails at confirmation. The most important opportunity is to show whose workspace changes and what will be lost. Detector found zero hits in 22 page files and five shared components. Browser and source checks exposed the gaps.

|Heuristic|/4|Evidence|
|---|---:|---|
|Status|3|Counts and toasts help, active section can disappear|
|Real-world match|2|Deletion sounds like revoking access|
|Control|3|Cancel and section-preserving switching|
|Consistency|2|Identical labels across scopes|
|Prevention|1|Reset and deletion lack context|
|Recognition|2|Invisible You marker|
|Efficiency|3|Searchable switcher, hidden mobile actions|
|Minimalism|3|Calm rows compete with creation|
|Recovery|2|Detail failures require reload|
|Help|2|Role guidance, missing password rules|

Technical scores out of four. Accessibility 2, performance 3 (full directory fetched and filtered locally, no scale benchmark), theming 3, responsive 2, integrity 2.

## Priorities

1. P1 $impeccable clarify — app/components/UserActionDialog.vue:146 warns about access only. Explain active resource deletion including API keys and integrations, and historical retention per ADR 0125.
2. P1 $impeccable harden — UserActionDialog.vue:115–131 hides target and consequences. Show the email and eight-character minimum. Self-reset preserves this session per src/users/users.controller.ts:63.
3. P1 $impeccable adapt — app/pages/users/[workspaceUserId].vue:74–119 and app/layouts/default.vue:90–99. Sidebar Models exits the workspace, tabs remain scoped. At 390px API Keys began at x=924. Long identity clipped twice. Reveal selected section and full identity, distinguish scopes.
4. P1 $impeccable harden — app/pages/users/index.vue:39–44,124–136 and app/assets/css/dashboard.css:1392. You badge has zero font size. Search email matched Added by, returning 31/31 for one address. Restore marker and filter on user email.
5. P1 $impeccable harden — app/components/RowActionsMenu.vue:37 and AppDialog.vue:22. Keyboard Escape from reset sends focus to body then Tab to Overview. Restore originating button.

## Additional findings

- P1 $impeccable colorize — dashboard.css:2675. Light Delete User 3.55:1, WCAG 1.4.3. Use --danger-ink at 5.37:1.
- P1 $impeccable adapt — dashboard.css:4508–4526. Playground’s five modes widen 390px to 532px. Stack and wrap controls.
- P2 $impeccable layout — users/index.vue:145. Mobile row actions at x=942. Keep role and actions by identity.
- P2 $impeccable distill — users/index.vue:88–119. Search at y=585 on phone. Desktop button wraps alone. Disclose form from toolbar.
- P2 $impeccable harden — usage, error-captures, models, providers, integrations [id].vue failure branches all require reload. Provide Retry like DataTable.

Tenant default, no-email notice and searchable switching help. Confidence peaks on entry and drops at confirmation. High load from poor chunking, 12 flat choices, recall of target and always-open creation. Alex can leave scope while comparing tenants. Sam loses keyboard position. Jordan may assume only login access ends.

Can a maintainer identify the target at confirmation? Should two Models links silently lead to different workspaces?
