---
name: Longpole
description: The expediting pass. A trace is a ticket on the rail; the dish the table waits on prints red.
colors:
  long-pole-red: "#c8102e"
  path-tint: "#f6d3d9"
  path-wash: "#fcf0f2"
  heat-lamp: "#e89a0c"
  heat-lamp-ink: "#7a5000"
  stainless: "#e1e6e9"
  stainless-recess: "#d3d9dd"
  ticket-stock: "#ffffff"
  seam: "#c3cbd0"
  seam-soft: "#e7ebee"
  rail-graphite: "#2b3136"
  rail-edge: "#8d979f"
  rail-ink: "#f2f4f5"
  rail-ink-muted: "#c2c9ce"
  rail-field: "#3a4147"
  ink: "#16191c"
  ink-secondary: "#4a5258"
  ink-tertiary: "#626b72"
  bar-grey: "#aab2b8"
  bar-grey-strong: "#7d878e"
  station-slate: "#4f6d8f"
  station-sage: "#6b8f71"
  station-heather: "#8a6a9a"
  station-teal: "#3f8f8b"
  station-brass: "#a08c5b"
  station-pewter: "#6f7f8f"
  station-olive: "#7d8450"
  station-rosewood: "#9a6b6b"
typography:
  ticket-time:
    fontFamily: "Barlow Condensed, Barlow, Helvetica Neue, Arial, sans-serif"
    fontSize: "2.25rem"
    fontWeight: 600
    lineHeight: 1.05
    letterSpacing: "-0.01em"
    fontFeature: "\"tnum\" 1"
  span-title:
    fontFamily: "Barlow Condensed, Barlow, Helvetica Neue, Arial, sans-serif"
    fontSize: "1.375rem"
    fontWeight: 600
    lineHeight: 1.1
  verdict:
    fontFamily: "Barlow Condensed, Barlow, Helvetica Neue, Arial, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "0.005em"
  figure:
    fontFamily: "Barlow Condensed, Barlow, Helvetica Neue, Arial, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 600
    lineHeight: 1
    fontFeature: "\"tnum\" 1"
  title:
    fontFamily: "Barlow, Helvetica Neue, Arial, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 600
    lineHeight: 1.2
  body:
    fontFamily: "Barlow, Helvetica Neue, Arial, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.45
    fontFeature: "\"tnum\" 1"
  small:
    fontFamily: "Barlow, Helvetica Neue, Arial, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: "Barlow, Helvetica Neue, Arial, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1.2
  data:
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: 1.5
rounded:
  mark: "2px"
  chip: "3px"
  panel: "6px"
  count: "10px"
spacing:
  hair: "2px"
  xs: "6px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
  xxl: "40px"
  row: "30px"
components:
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.ticket-stock}"
    rounded: "{rounded.panel}"
    padding: "0 14px"
    height: "36px"
  button-primary-disabled:
    backgroundColor: "{colors.stainless}"
    textColor: "{colors.ink-tertiary}"
  button-quiet:
    backgroundColor: "{colors.ticket-stock}"
    textColor: "{colors.ink}"
    rounded: "{rounded.panel}"
    padding: "0 14px"
    height: "36px"
  button-quiet-pressed:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.ticket-stock}"
  button-rail:
    backgroundColor: "{colors.rail-graphite}"
    textColor: "{colors.rail-ink-muted}"
    rounded: "{rounded.panel}"
    padding: "0 12px"
    height: "36px"
  button-rail-hover:
    backgroundColor: "{colors.rail-field}"
    textColor: "{colors.rail-ink}"
  tab:
    textColor: "{colors.ink-secondary}"
    padding: "0 12px"
    height: "44px"
  tab-selected:
    textColor: "{colors.ink}"
  chip:
    backgroundColor: "{colors.stainless}"
    textColor: "{colors.ink}"
    rounded: "{rounded.chip}"
    padding: "1px 6px"
  finding-card:
    backgroundColor: "{colors.ticket-stock}"
    textColor: "{colors.ink}"
    rounded: "{rounded.panel}"
    padding: "12px 14px"
  error-stamp:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.ticket-stock}"
    typography: "{typography.figure}"
    rounded: "{rounded.mark}"
    padding: "1px 5px"
  waterfall-row:
    backgroundColor: "{colors.ticket-stock}"
    height: "30px"
  waterfall-row-selected:
    backgroundColor: "{colors.stainless}"
  waterfall-row-highlight:
    backgroundColor: "{colors.path-wash}"
  span-bar:
    backgroundColor: "{colors.bar-grey}"
    rounded: "{rounded.mark}"
    height: "12px"
  span-bar-on-path:
    backgroundColor: "{colors.path-tint}"
  span-bar-own-time:
    backgroundColor: "{colors.long-pole-red}"
  slack-tail:
    backgroundColor: "{colors.heat-lamp}"
    height: "4px"
  input-paste:
    backgroundColor: "{colors.ticket-stock}"
    textColor: "{colors.ink}"
    typography: "{typography.data}"
    rounded: "{rounded.panel}"
    padding: "10px 12px"
---

# Design System: Longpole

## Overview

**Creative North Star: "The Expediting Pass"**

A request is a ticket at the kitchen pass, and it goes out when its slowest dish is ready. Longpole is drawn as that pass: white ticket stock laid on a cool stainless ground, a dark graphite ticket rail across the top, and two-colour impact-printer ink. Everything prints in black. The one chain of work the request waited on prints in red, and nothing else is allowed to.

The system is dense and quiet on purpose. Rows are 30px, panels divide with hairline seams, and colour is withheld from almost every mark so that the red chain reads at a glance down the rail. Service identity lives in a small muted station tab at the start of each row and never spreads to the bars. Slack, the time a span sat ready before anyone needed it, is the only other hue: a thin heat-lamp amber tail. Errors do not get a colour at all; they are an ink stamp and a hatched bar, the way a kitchen marks an 86.

The interface rejects the trace viewer's rainbow of service-coloured bars where every span shouts equally, drop shadows and floating cards, and easing glides. The single piece of motion is mechanical: when a what-if is applied, bars step along the rail in four short jumps, like tickets pushed down the pass.

**Key Characteristics:**
- Black ink for everything; red only for the critical path; amber only for slack tails.
- Station-tab colours identify services and do nothing else.
- Flat panels on a stainless ground, divided by 1px hairlines. No shadows.
- Barlow Condensed 600 for times, durations and the verdict; Barlow for interface text; tabular figures throughout.
- One motion: stepped bar movement (four steps over 180ms) on a what-if.

## Colors

A cool, nearly colourless steel-and-paper palette carrying one printer red, one lamp amber, and a row of muted station tabs.

### Primary
- **Long Pole Red** (long-pole-red): the critical path and only the critical path. It fills a path span's own time on its bar, the 3px rule in the left gutter of every critical row, the duration text on critical rows, the ticket's total time (and the after-time while a what-if is applied), the share bars in the Services table (share of time on the path), the "waited on" key swatch, and the middle ticket in the logo. 5.9:1 on ticket stock.
- **Path Tint** (path-tint): the rest of a path span's bar around its own red pieces, so the chain reads as one run with the red marking where its own work happened. Also the text-selection colour.
- **Path Wash** (path-wash): the row background when a finding highlights the spans it names.

### Secondary
- **Heat Lamp** (heat-lamp): slack tails only. A 4px amber tail after a bar shows how long the span sat ready before its parent needed it.
- **Heat Lamp Ink** (heat-lamp-ink): the amber dark enough to set as text (6.9:1 on stock), for any slack figure that needs to be read rather than seen.

### Tertiary: station tabs
Eight muted tabs, assigned to services in order of first appearance and cycled after eight: **Slate** (station-slate), **Sage** (station-sage), **Heather** (station-heather), **Teal** (station-teal), **Brass** (station-brass), **Pewter** (station-pewter), **Olive** (station-olive), **Rosewood** (station-rosewood). They appear as a 4px by 14px tab before a span name, a 6px by 40px tab beside the span title in the inspector, the legend tabs and stacked segments of the ticket's critical-path-by-service bar, and the row tabs in the Services table.

### Neutral
- **Stainless** (stainless): the page ground under every panel; also selected rows, the what-if well, chips, counts, moot findings and the disabled primary button.
- **Stainless Recess** (stainless-recess): the trace-picker strip under the ticket when a file holds several traces.
- **Ticket Stock** (ticket-stock): every working surface: the ticket header, drawers, the waterfall panel, the inspector, finding cards, inputs.
- **Seam** (seam) and **Soft Seam** (seam-soft): 1px hairlines. Seam divides panels, the ticket, drawers, axis and tabs; Soft Seam divides rows, table lines and the name column from the bar track.
- **Rail Graphite** (rail-graphite), **Rail Edge** (rail-edge), **Rail Field** (rail-field), **Rail Ink** (rail-ink), **Rail Ink Muted** (rail-ink-muted): the top bar. Graphite ground, a polished 1px edge line along its bottom, Field for hovered or open controls, Ink for the wordmark and active text, Muted ink (9.0:1) for resting controls.
- **Ink** (ink), **Ink Secondary** (ink-secondary, 7.9:1), **Ink Tertiary** (ink-tertiary, 5.4:1 on stock, 4.6:1 on steel): all text, the primary button, stamps and focus rings.
- **Bar Grey** (bar-grey) and **Bar Grey Strong** (bar-grey-strong): every span bar off the path, the ghost outline of where a bar was before a what-if, the dashed outline of a detached span, and hover borders.

### Named Rules
**The Long Pole Rule.** Red marks the critical path and nothing else: path bars, path durations, the left rule, the ticket time. Never use it for errors, warnings, buttons, links, selection state or emphasis.

**The Station Tab Rule.** Service colours mark which service a span belongs to and nothing else. Bars stay ink-grey unless they are on the path or errored; a service never colours its bars.

**The Heat Lamp Rule.** Amber is for slack tails. It is not a warning colour.

## Typography

**Ticket Font:** Barlow Condensed 600 (with Barlow, Helvetica Neue, Arial)
**Interface Font:** Barlow 400, 500, 600 (with Helvetica Neue, Arial)
**Data Font:** the system monospace stack, for pasted JSON, environment settings and attribute values

**Character:** one family across widths, the way a printed kitchen ticket uses a condensed face for the order and a plain one for the notes. The condensed cut carries every number someone will quote; the regular width carries everything they read.

### Hierarchy
- **Ticket time** (Barlow Condensed 600, 2.25rem, 1.05; 1.75rem under 860px): the root operation and total duration in the ticket header, the one heading on the page.
- **Span title** (Barlow Condensed 600, 1.375rem, 1.1): the selected span's name in the inspector.
- **Verdict** (Barlow Condensed 600, 1.0625rem, 1.3): the one line under the ticket that says what the request waited on.
- **Figure** (Barlow Condensed 600, 0.9375rem, 1): row durations, inspector facts (at 1.0625rem), finding savings (at 1.0625rem), the "Applied" stamp, the error flag (at 0.75rem).
- **Title** (Barlow 600, 1.0625rem, 1.2): drawer headings; finding titles take Barlow 600 at body size.
- **Body** (Barlow 400, 0.9375rem, 1.45): interface text. Prose lines are capped at 68 to 90ch.
- **Small** (Barlow 400, 0.8125rem): help text, notes, the source line, the legend, the Services table.
- **Label** (Barlow 500, 0.75rem): axis ticks, column headers, fact names, chips. Sentence case, no tracking.
- **Data** (monospace, 0.8125rem, 1.5; attribute values at 0.75rem).

### Named Rules
**The Printed Figure Rule.** Times, durations and the verdict line are set in Barlow Condensed 600. Every number in the app uses tabular figures (set on the body), so columns of durations line up.

**The No Kicker Rule.** No labels stacked above headings: no eyebrows, no uppercase tracked captions. A heading stands on its own; context goes in a sentence beside or below it.

## Layout

One screen, four rows: the steel rail (52px), an optional drawer, the ticket header, then the pass filling what is left. The pass is a two-column grid with 12px gutters and 12px padding: the waterfall panel takes the remaining width, the inspector is fixed at 400px (300px under 1100px). Under 860px the pass stacks to one column, the page scrolls, and the waterfall panel is 70vh tall.

The waterfall is a three-column grid per row: a 12px gutter for the red path rule, a name column (minmax(220px, 34%), widening to 38% at tablet and 44% then 50% on phones), and the bar track, with 64px of right padding (32px tablet, 24px and then 12px on phones) so end labels have room. Rows are 30px and virtualised; nesting indents 12px a level (6px on phones). On phones the duration leaves the name column and sits on the track beside its bar, odd axis ticks only are kept, the key is hidden and rail buttons collapse to 18px icons.

Spacing is a small set of steps: 2px between pole-bar segments, 6 and 8px inside controls and lists, 12px panel gutters and card gaps, 16px inspector padding, 20px page edge padding, 40px between the ticket's main block and its pole bar.

## Elevation & Depth

Flat. Nothing on Longpole casts a shadow. Depth comes from the two-tone ground: white ticket stock sits on stainless steel, and every edge between surfaces is a 1px hairline. The rail is set apart by its dark graphite and a single lighter edge line, not by lift. The one inset line in the system, the 1px bar-grey outline around a selected row, is drawn as an inset ring and reads as a hairline, not a shadow.

### Named Rules
**The Hairline Seam Rule.** Panels divide with 1px seams, never shadows. A surface that needs separation gets a seam or a step in ground tone.

## Shapes

Corners are small and practical. Panels, cards, buttons, inputs and the what-if well use 6px. Marks on the rail (bars, flags, the "Applied" stamp, pole-bar segments, share bars) use 2px; chips 3px; the only pill is the 10px count badge on a tab. Station tabs are thin upright slips with a 1px corner. Slack tails are squared at the start and rounded 2px at the end, so they read as running off their bar.

Errors use pattern instead of colour: a 135-degree stripe at 3px intervals across the bar (grey on grey off the path, red on deep red for a span's own time on the path, tint on darker tint for the rest of a path bar), plus the ink "Error" flag. A detached span is a dashed outline; a bar's pre-what-if position is a solid grey outline at 70% opacity.

## Components

### Buttons
- **Shape:** gently squared (6px), 36px tall, Barlow 500.
- **Primary:** solid ink with white text, 0 14px. Hover lifts to a lighter graphite. Disabled drops to stainless with tertiary ink and a seam border.
- **Quiet:** white stock with a seam border; hover darkens the border to strong bar grey; pressed (aria-pressed) inverts to solid ink, which is how the what-if quick choices (25%, 50%, Instant) show the current one.
- **Rail:** transparent on graphite with muted rail ink; hover or open fills with Rail Field and brightens the text. The Examples select uses the same shape with a Field-coloured border and a drawn chevron.
- **Icon and link:** 36px square icon buttons, ink-secondary, stainless on hover. Link buttons are underlined ink with a 3px offset.
- **Focus:** a 2px ink outline at 2px offset everywhere; rail-ink on the rail.

### Tabs (inspector)
Findings, Span, Services. 44px tall, ink-secondary at rest, ink with a 2px ink underline when selected, sitting on the panel's seam. A stainless pill carries the findings count.

### Cards / Containers
- **Corner Style:** 6px.
- **Background:** ticket stock on the stainless ground; the what-if well is stainless inside a stock panel.
- **Shadow Strategy:** none (see Elevation & Depth).
- **Border:** 1px seam. A finding card darkens to strong bar grey on hover and to ink when open; a moot finding (one that would save nothing) drops to stainless with tertiary text.
- **Internal Padding:** 12px 14px for finding cards, 14px for the what-if well, 16px for the span panel.

### Inputs / Fields
- **Style:** the paste area is white stock, 1px seam, 6px corners, monospace 0.8125rem.
- **Focus:** the global 2px ink outline, drawn flush (0 offset).
- **Error:** an ink stamp: a 1.5px ink border box with ink text at weight 500. No red.
- **Slider:** the what-if range input takes ink as its accent; its output sits right-aligned at 600.

### Navigation
The steel rail: graphite, 52px, wordmark at left (logo plus "Longpole" in Barlow Condensed 600, 1.25rem), actions right (Open trace, Examples select, Live capture). Drawers for opening and capturing open beneath it on white stock with a seam below and a close button at top right.

### Waterfall (signature)
A ticket rail of spans. Each row: the red path rule in the gutter (critical rows only), an expand chevron, the station tab, the operation name (500 when critical), and the duration in Barlow Condensed 600 (red when critical); then the bar track with a time axis above. Bars are 12px grey; on the path they become tint with the span's own time in solid red. Slack tails hang off the bar's end in 4px amber. Hover tints the row faintly; a finding's spans get the path wash; the selected row is stainless with a hairline ring. Removed spans strike through. An unawaited span carries a quiet "not awaited" flag; an errored one carries the ink "Error" flag over a hatched bar.

### Ticket header (signature)
The source sentence in small tertiary ink, then the one heading: root operation and total time in Barlow Condensed 600, the time in red. With a what-if active the original time is struck through in tertiary ink, followed by "to" and the new time in red, and the line below states the saving, what was assumed, whether the long pole moved, and a Reset link. Without one, that line is the verdict. To the right, the critical path as a 10px stacked bar by service in station-tab colours with a five-entry legend.

### Stamps
The "Applied" mark on a finding and the "Error" flag are ink stamps: Barlow Condensed 600, 2px corners, either a 1.5px ink border on stock or solid ink with white text.

### Motion
One motion only. When a what-if is applied or changed, bars and slack tails move to their new position and width in four steps over 180ms (steps(4, end)), never eased. Everything else changes instantly. Under reduced motion all transitions are removed.

## Do's and Don'ts

### Do:
- **Do** keep every bar ink-grey (bar-grey) unless it is on the critical path, errored or selected.
- **Do** mark the critical path in three ways at once: red own-time on the bar, the 3px red rule in the left gutter, and the red duration, so it is never colour-only.
- **Do** show an error as an ink stamp and a hatched bar, with the word Error.
- **Do** set times, durations and the verdict in Barlow Condensed 600 with tabular figures.
- **Do** divide surfaces with 1px seams on a stainless ground.
- **Do** step bars four times over 180ms when a what-if is applied, and nothing more.

### Don't:
- **Don't** use red for anything but the critical path: not for errors, destructive actions, alerts, links or selection.
- **Don't** use amber for anything but slack tails.
- **Don't** colour bars, text or backgrounds by service; station tabs are the only place service colour appears.
- **Don't** add drop shadows, glows or floating cards.
- **Don't** stack a label, eyebrow or uppercase caption above a heading.
- **Don't** ease or animate state changes beyond the stepped bar move.
