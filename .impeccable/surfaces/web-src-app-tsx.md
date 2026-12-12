---
version: 1
slug: "web-src-app-tsx"
primary_target: "web/src/App.tsx"
related_targets: []
---

Scope: the Longpole app (one page: load a trace by paste, file, example or live capture; the waterfall with the critical path; what-if replay; findings; a span inspector). Mode: Operate.
Audience: backend engineers and SREs investigating one slow request; tech leads reviewing a performance fix. Task: open a trace, see what the request waited on, try making a span faster, read the ranked findings, copy a summary.
Constraints: light theme (daylight office, large monitor beside the team's tracing tool); WCAG 2.2 AA; critical path and errors never colour-only; keyboard-first waterfall; reduced motion respected; up to about 20,000 spans.
Decision: the owner is away and asked for the work to continue ("use the default choices"); the assigned roll was taken without a decision page, as on the earlier projects. Challengers judged in-thread: the dark developer console was competitive (holds audience identification, loses product clarity); the rest were declined. Each lent one discipline (raises below).
First load: a bundled example (a real trace recorded from the demo shop in examples/, labelled as such) so the first viewport shows the product working.

## Direction contract

THESIS: A request is a ticket at the kitchen pass and it goes out when its slowest dish is ready. The waterfall is the ticket rail: the dish the table waits on prints in the printer's red, every other span shows its heat-lamp time (how long it sat ready before anyone needed it). Refuses the trace viewer's rainbow of service-coloured bars where every span shouts equally.

OWN-WORLD: White ticket stock on a cool stainless ground; the shell rail is the steel ticket rail, dark graphite with a polished edge line. Two-colour impact-printer ink: black for everything, red only for the critical path (the long pole). Heat-lamp amber only for slack tails. Station tabs: each service gets a small muted colour tab and nothing else; bars stay ink-grey unless critical or selected. Errors are an "86" stamp: black ink, hatched bar, the word Error. Barlow across widths: Barlow Condensed bold for ticket headers, durations and the verdict line; Barlow for interface text; tabular figures for every number.

STORY: The engineer drops a trace, reads one line (total time and what it waited on), sees the red chain down the rail, drags a span faster and watches the ticket replay, reads which findings save real time, and copies the summary into the issue.

FIRST VIEWPORT: Steel rail: wordmark, Open trace (paste or file), Examples menu, Live capture. Ticket header strip: root operation, total duration, the critical path as a stacked bar by service, and when a what-if is active the before and after times with Reset. Left ~66%: the waterfall, a time axis on top, one row per span (service tab, name, bar track), critical rows marked by a red rule at the left edge as well as red bars, amber slack tails. Right ~34%: inspector with tabs Findings, Span (details and the what-if slider), Services.

FORM: assigned direction, position 3 of 7 on my grounded list (restaurant kitchen expediting pass and ticket rail). seed:304ab28bb3ad66bc. Signature move: replay on the rail: dragging the what-if slider re-runs the trace live, later spans slide left from a ghost of where they were, slack tails grow and shrink, and when the long pole moves to another branch the red reprints on the new chain and the header names where it went. Raise from airport signage: the followed route re-signs itself after every turn; after any what-if the critical path re-marks itself in the waterfall, the service bar and the findings at once. Raise from dark developer console (competitive): panels divide with hairline seams, never shadows. Raise from vertical feed: the selected finding owns the inspector and the next is one key away (j and k). Raise from acetate manual: no easing curves on state changes; marks step in two frames like a printer advancing. Raise from catalog sleeve: only critical, selected or errored spans carry colour; everything else is ink. Raise from type specimen: one control drives the whole page live; the slider replays every row as it moves, not on release.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
