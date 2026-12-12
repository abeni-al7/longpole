# Longpole: spec

## The problem

A slow request in a system of services is rarely slow everywhere. Most of its spans overlap with something longer, so making them faster changes nothing the user can feel. The time the user waits is decided by one chain of work, the critical path: the long pole in the tent.

Trace viewers draw every span as a bar on a waterfall and leave the reader to work out which bars matter. Jaeger can highlight the current critical path, but nothing answers the question an engineer actually has before spending a week on an optimisation: if I make this call twice as fast, how much faster does the request get? The honest answer is often "not at all", because once one span shrinks, another branch becomes the long pole. Uber built an internal tool (CRISP) around exactly this observation. There is no open tool that does it for an OpenTelemetry trace.

## Who it is for

Backend engineers and SREs looking at one slow request (a trace pulled from Jaeger, Tempo, Honeycomb or an OpenTelemetry collector) who need to decide what to fix first, and reviewers who want a fix's expected gain stated before it is built.

## What it does

1. **Reads a trace.** Paste or drop a file: OTLP JSON (a single `TracesData` object or the collector file exporter's JSON Lines), Jaeger's JSON export, or Zipkin v2 JSON. Everything after reading happens in the browser.
2. **Finds the critical path.** The chain of spans and gaps that decided when the request finished, drawn over the waterfall, with the time it spent in each service.
3. **What if.** Pick any span and make it faster (a slider from 0 to 100 percent, or "instant"). Longpole replays the trace with the new duration and shows the new end-to-end time, which spans moved, and whether the long pole moved to another branch. Every span on the critical path also gets a ceiling: how much the request would gain if that span took no time at all.
4. **Findings.** Patterns a person would point at, each with its estimated gain computed by the same replay:
   - calls made one after another that could have run together (sibling calls to different places, back to back)
   - the same query repeated many times in a row under one parent (N+1)
   - retries: repeated calls after an error
   - time a service spent on its own, not waiting on any call it made, while on the critical path
   - a wait before a span's first child started (queueing, connection setup), reported as part of that span's own work
   - errors on the critical path
5. **Live capture.** Create a capture session and point any OpenTelemetry SDK or collector at it (`OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` plus a bearer token). Traces appear in the browser as they arrive. Sessions and their spans are deleted after 24 hours.
6. **Share the finding, not the trace.** Copy a Markdown summary of the critical path and the top findings for an issue or pull request.

## How the replay works (and what it assumes)

A trace records when things happened, not why. To replay a faster span, Longpole needs to know what would move. It assumes a span waits for every sibling that finished before it started, and for nothing else; and that a parent's own time between children stays the same length. Shrinking a span therefore pulls forward every later sibling that started after it ended, and everything under them, and the parent finishes when its last child and its own trailing work finish. This is the same assumption the critical-path algorithm itself makes. It can be wrong (two calls may be back to back by coincidence), so every estimate says "if" and the waterfall shows what moved.

Spans that end after their parent (fire-and-forget work, `FOLLOWS_FROM` links) do not hold the parent up and are kept off the critical path.

## Out of scope

- Aggregating many traces into percentiles (CRISP's main mode). One request at a time.
- Storing traces long-term or acting as a tracing backend.
- Metrics and logs.

## Example data

The examples are real traces, recorded from a small shop made of three services in `examples/shop` (a Python storefront, inventory and payment) instrumented with the OpenTelemetry SDK and exported through Longpole's own capture endpoint. The slow checkout has a real N+1 and two calls that could run together; the fixed checkout is the same request after the fix, so the predicted gain can be checked against the measured one.

## Success

A reviewer opens the example and, within a minute and without reading the docs, can say which call to fix first, how much it should save, and why fixing the slowest-looking span would not help.
