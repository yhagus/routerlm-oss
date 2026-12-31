---
name: RouterLM
description: Provider-neutral LLM routing gateway control plane for platform teams.
colors:
  ink: "#1d1d1f"
  ink-secondary: "#424245"
  muted: "#6e6e73"
  paper: "#f2f2f5"
  panel: "#ffffff"
  panel-secondary: "#fafafc"
  line: "#e3e3e8"
  line-soft: "#ededf0"
  chip: "#f2f2f7"
  faint: "#6e6e73"
  accent-success: "#248a3d"
  accent-warning: "#b25000"
  accent-danger: "#ff3b30"
  glass: "rgba(255, 255, 255, 0.62)"
  track: "#e8e8ed"
  bar-fill: "#aeaeb2"
typography:
  body:
    fontFamily: "Plus Jakarta Sans Variable, Plus Jakarta Sans, ui-sans-serif, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.4
  reading:
    fontFamily: "Plus Jakarta Sans Variable, Plus Jakarta Sans, ui-sans-serif, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.55
  meta:
    fontFamily: "Plus Jakarta Sans Variable, Plus Jakarta Sans, ui-sans-serif, system-ui, sans-serif"
    fontSize: "11px"
    fontWeight: 400
    lineHeight: 1.4
  title:
    fontFamily: "Plus Jakarta Sans Variable, Plus Jakarta Sans, ui-sans-serif, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 650
    lineHeight: 1.25
    letterSpacing: "-0.025em"
  metric:
    fontFamily: "Plus Jakarta Sans Variable, Plus Jakarta Sans, ui-sans-serif, system-ui, sans-serif"
    fontSize: "32px"
    fontWeight: 650
    lineHeight: 1
    letterSpacing: "-0.04em"
  label:
    fontFamily: "Plus Jakarta Sans Variable, Plus Jakarta Sans, ui-sans-serif, system-ui, sans-serif"
    fontSize: "10px"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "0.12em"
  docs-title:
    fontFamily: "Plus Jakarta Sans Variable, Plus Jakarta Sans, ui-sans-serif, system-ui, sans-serif"
    fontSize: "28px"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "-0.035em"
  docs-section:
    fontFamily: "Plus Jakarta Sans Variable, Plus Jakarta Sans, ui-sans-serif, system-ui, sans-serif"
    fontSize: "20px"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.03em"
  docs-section-compact:
    fontFamily: "Plus Jakarta Sans Variable, Plus Jakarta Sans, ui-sans-serif, system-ui, sans-serif"
    fontSize: "18px"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.03em"
  docs-subsection:
    fontFamily: "Plus Jakarta Sans Variable, Plus Jakarta Sans, ui-sans-serif, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 650
    lineHeight: 1.35
    letterSpacing: "-0.015em"
  docs-lede:
    fontFamily: "Plus Jakarta Sans Variable, Plus Jakarta Sans, ui-sans-serif, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.55
  docs-lede-compact:
    fontFamily: "Plus Jakarta Sans Variable, Plus Jakarta Sans, ui-sans-serif, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.55
  docs-body:
    fontFamily: "Plus Jakarta Sans Variable, Plus Jakarta Sans, ui-sans-serif, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.6
  docs-table:
    fontFamily: "Plus Jakarta Sans Variable, Plus Jakarta Sans, ui-sans-serif, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.5
  docs-value:
    fontFamily: "JetBrains Mono Variable, JetBrains Mono, ui-monospace, Menlo, monospace"
    fontSize: "13px"
    fontWeight: 600
    lineHeight: 1.35
  docs-code:
    fontFamily: "JetBrains Mono Variable, JetBrains Mono, ui-monospace, Menlo, monospace"
    fontSize: "12.5px"
    fontWeight: 400
    lineHeight: 1.6
rounded:
  xs: "6px"
  sm: "8px"
  md: "10px"
  box-sm: "12px"
  box: "14px"
  lg: "18px"
  xl: "22px"
  pill: "999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "21px"
  xxl: "24px"
components:
  button-primary:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "0 14px"
    height: "38px"
  button-quiet:
    backgroundColor: "transparent"
    textColor: "{colors.ink-secondary}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: "0 14px"
    height: "38px"
  panel:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "18px 21px"
  input:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: "0 11px"
    height: "34px"
  nav-item:
    backgroundColor: "transparent"
    textColor: "{colors.ink-secondary}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: "9px 10px"
    height: "36px"
  model-bar:
    backgroundColor: "{colors.panel-secondary}"
    textColor: "{colors.ink}"
    padding: "12px 14px 12px 16px"
  route-list-item:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    padding: "11px 14px"
  route-list-item-blocked:
    backgroundColor: "{colors.panel-secondary}"
    textColor: "{colors.ink}"
  segmented:
    backgroundColor: "{colors.track}"
    rounded: "{rounded.sm}"
    padding: "2px"
  segmented-option:
    backgroundColor: "transparent"
    textColor: "{colors.ink-secondary}"
    typography: "{typography.body}"
    padding: "0 12px"
    height: "26px"
  segmented-option-active:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
  sheet:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "20px"
    width: "380px"
  docs-title-cells:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    typography: "{typography.docs-value}"
    padding: "10px 18px"
  docs-figure:
    backgroundColor: "{colors.panel-secondary}"
    textColor: "{colors.ink}"
    typography: "{typography.docs-code}"
    rounded: "{rounded.box-sm}"
    padding: "12px 14px"
  docs-figure-header:
    backgroundColor: "{colors.panel-secondary}"
    textColor: "{colors.ink-secondary}"
    typography: "{typography.body}"
    padding: "5px 6px"
    height: "38px"
  docs-table:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink-secondary}"
    typography: "{typography.docs-table}"
    rounded: "{rounded.box-sm}"
    padding: "11px 14px"
  docs-table-head:
    backgroundColor: "{colors.panel-secondary}"
    textColor: "{colors.muted}"
    typography: "{typography.label}"
    padding: "8px 12px"
  docs-sheet:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "26px 36px 22px"
    width: "980px"
  docs-pager-link:
    backgroundColor: "{colors.panel-secondary}"
    textColor: "{colors.ink}"
    typography: "{typography.title}"
    rounded: "{rounded.box-sm}"
    padding: "11px 14px 12px"
  docs-search-dialog:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    width: "620px"
---

# Design System: RouterLM

<!-- impeccable:design-map -->
Name: RouterLM
Colors: secondary: accent-success #248a3d; tertiary: accent-warning #b25000; neutral: ink #1d1d1f; neutral: paper #f2f2f5; neutral: panel #ffffff; neutral: chip #f2f2f7; neutral: faint #6e6e73
Fonts: Plus Jakarta Sans Variable (body, reading, meta, title, metric, label, docs-title, docs-section, docs-section-compact, docs-subsection, docs-lede, docs-lede-compact, docs-body, docs-table); JetBrains Mono Variable (docs-value, docs-code)
Type sizes: body 12px, reading 13px, meta 11px, title 15px, metric 32px, label 10px, docs-title 28px, docs-section 20px, docs-section-compact 18px, docs-subsection 15px, docs-lede 16px (+5 more in the frontmatter)
Spacing: xs 4px, sm 8px, md 12px, lg 16px, xl 21px, xxl 24px
Radius: xs 6px, sm 8px, md 10px, box-sm 12px, box 14px, lg 18px, xl 22px, pill 999px
North Star: "The Quiet Control Plane"
Rules:
- The No-Black Rule. The dark canvas never drops toward `#000`; it stays a graphite around 10% lightness, and every surface above it steps up from there, so panels read by tone, not by heavy shadow.
- The State-Only Accent Rule. Use green, amber, and red to communicate gateway state.
- The Reading-Size Rule. Conversation text reads at 13px; data, controls and receipts stay at 12px, and meta at 11px.
- The Numeric-Clarity Rule. Apply tabular numerals to requests, latency, usage, percentages, and other values users compare vertically.
- (+8 more)
Elevation:
- Panel ambient: 0 1px 2px rgba(0, 0, 0, 0.03), 0 6px 20px rgba(0, 0, 0, 0.04)
- Floating chrome: 0 1px 1px rgba(0, 0, 0, 0.04), 0 12px 32px rgba(0, 0, 0, 0.08)
- Toast pop: 0 12px 32px rgba(0, 0, 0, 0.14)
- Segmented thumb: 0 1px 2px rgba(0, 0, 0, 0.08)
- (+4 more)
Don't:
- Don't introduce gradients, decorative patterns (beyond the Route Field), or arbitrary bright accents.
- Don't use pills for large buttons, cards, or navigation containers.
- Don't turn every metric into a separate floating card; preserve the band and panel compositions.
- Don't use monospace as a generic technical costume; reserve tabular numerals for measured data.
- Don't use green, amber, or red for branding or emphasis unrelated to operational state.
- Don't target vendored components with dashboard stylesheet rules, or define shadcn's colour variables globally.
- Don't box a receipt or other answer footnote in a card; rule it off with a hairline.
Components (16): Buttons, Chips, Navigation, Data Tables, Model Bar, Route List, Receipt, Segmented Control, Sheets, Primary Button, Search Input, Navigation Item, Docs Title Block, Docs Code Figure, Docs Table, Docs Pager
Full: .impeccable/design-full.md (read a section when you need its detail)
