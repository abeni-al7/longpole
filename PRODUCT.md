# Product

<!-- impeccable:product-schema 1 -->

> Inferred from the owner's brief ("use the default choices"; the owner is away and asked for the work to continue without them); no interview was run. Facts marked (inferred) are open to correction.

## Platform

web

## Stack

delegated: a TypeScript core package (trace readers for OTLP JSON, Jaeger and Zipkin; trace tree; critical path; replay; findings) that runs in the browser and in tests. React + Vite frontend, static. A small Go service receives live traces over OTLP/HTTP (JSON and protobuf) for capture sessions and stores them for 24 hours in Neon Postgres; the browser reads them back. The analysis never runs on the server.

## Users

Backend engineers and SREs with one slow request in front of them, usually a trace copied out of Jaeger, Tempo, Honeycomb or a collector's file exporter, who must decide what to optimise first. Tech leads reviewing a performance fix who want the expected gain stated before it is built. They read waterfalls daily; few have worked out a critical path by hand. (inferred)

## Product Purpose

Longpole shows the chain of work that decided how long a request took, and answers "if I make this faster, how much faster does the request get?" by replaying the trace with the change. Success: within a minute of opening a trace, an engineer can name the call to fix first, its expected saving, and why the slowest-looking span would not help.

## Positioning

Trace viewers draw every span and leave the reader to work out which ones matter; Jaeger highlights the current critical path but cannot say what happens after a change, when the long pole moves to another branch. Longpole replays the trace, so every estimate already accounts for that shift. It works on a pasted file with nothing installed and keeps the trace in the browser.

## Operating Context

A browser tab beside the team's tracing tool during an investigation or a performance review, often on a large monitor. Traces are pasted or dropped in; live capture is used while reproducing a slow request locally. Findings get pasted into an issue or pull request.

## Capabilities and Constraints

- OTLP JSON (object or JSON Lines), Jaeger JSON, Zipkin v2 JSON. Up to about 20,000 spans in one trace.
- Pasted traces never leave the browser. Live capture stores spans for 24 hours, then deletes them; sessions are anonymous and token-protected.
- No AI features: every number comes from the replay and can be checked.

## Evidence on Hand

No users or testimonials. Example traces must be real recordings (the shop in examples/), labelled as recorded from a demo app.

## Product Principles

1. The critical path first; everything else is context.
2. Every estimate is a replay, and says what it assumed.
3. Show what moved: a what-if is a picture, not just a number.
4. Plain service and operation names; no tracing jargon without a gloss.

## Accessibility & Inclusion

WCAG 2.2 AA. The critical path and findings are never colour-only (marks, labels and pattern carry them). Waterfall navigable by keyboard; every span reachable without a mouse. Reduced motion respected.
