---
version: 1
slug: "docs-app-html"
primary_target: "docs/app.html"
related_targets: ["docs/index.html"]
---

Scope: docs/app.html (crew phone app, warehouse queue, manager event board, schedule, items/pars, team, night report) and docs/index.html (landing, Persuade but small).
Mode: Operate (app), Persuade (landing).
Audience/job: see PRODUCT.md. Proof: the live demo with labelled sample data.
Constraints: vanilla JS modules, no build step, offline demo, WCAG AA, phone first.
Design delegated by the user ("Design is up to you"): assigned direction built without a decision page.

## Direction contract

THESIS: Every hand-off is a printed case label. Requests, counts and deliveries read like the pick labels and keg collars the crew already handles; refuses the grey SaaS dashboard with one blue accent.

OWN-WORLD: Bright label-stock white (dark: pallet-wrap charcoal) with black flexo ink; kraft corrugated brown as the shell rail; keg-collar colors code item families (beer gold, wine plum, spirits blue, mixers green, supplies slate); safety-tape orange only for out-of-stock and needs-a-person. Barlow / Barlow Condensed, the highway-grotesk cut of case printing; tabular figures for every count.

STORY: Crew open the phone and see their bar, partner, doors countdown and one next action; tap Out or Low and watch their label get stamped Assigned, Picked, Delivered. Warehouse works a queue of labels. Manager sees only orange: what needs a person, plus the per-bar night report.

FIRST VIEWPORT: Crew: kraft top bar with venue and event, a full-width "tonight" label (bar name monumental, partner, doors countdown), the next task as the one primary button, bottom tab bar (Tonight, Count, Requests, Ask). Manager desktop: left kraft rail nav, needs-a-person strip on top, request label board, bar staffing grid.

FORM: assigned candidate 4 of 7 (distributor case stock and pick labels); seed:605814b020bb3062. Raises: one next action owns the phone (from vertical feed); open and close counts registered at the same scale (botanical folio); cancelled is stamped VOID, never deleted (ticket wallet); manager board packs ruled modules without whitespace inflation (high-density web); every state is told by stamp shape and word, never color alone (emission rail).

FINISH: "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"
