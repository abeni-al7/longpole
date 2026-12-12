# 0003: Children are read inside their parent; small RPC overruns are skew

## Context

Spans from different hosts are timed by different clocks. A server span routinely starts a little before the client call that reached it, or ends a little after it, because the clocks disagree by a millisecond or two, or because the server finishes writing its response after the client has read it. Taken literally, such a server span "outlived" its caller and would look like fire-and-forget work, dropping the whole remote call off the critical path. The demo shop's payment calls did exactly this.

## Decision

- A child that starts before its parent is read as starting with it, and a waited child is read as ending no later than its parent. The waterfall still draws the recorded times; the span panel says the times were adjusted.
- A child that ends after its parent counts as "not awaited" only when it overruns by more than 100 µs, and, when it is a server span under a client span, only when the overrun is more than half of its own length. Smaller overruns on a client/server pair are skew.

## Consequences

- Remote calls stay on the critical path when the clocks disagree slightly.
- A server that keeps working long after its client gave up (a timeout) is still recognised as not awaited.
- The half-its-length rule is a judgement call. It is in one place (`tree.ts`) and tested.
