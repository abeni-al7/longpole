# 0004: The critical path follows the last-finishing child; savings come from replay

## Context

The critical path of one request is the chain of work that decided when it finished. Jaeger and Uber's CRISP compute it by walking backwards from the end of the root: at each moment, the request was waiting on the child that finished last before that moment, or else on the parent's own work.

## Decision

`critical.ts` implements that walk iteratively (deep traces would overflow a recursive version) over the replayed times, producing segments of own time per span. Findings never estimate savings by adding up durations. Each finding carries a what-if, and its saving is the recorded total minus the replayed total. Own work is measured after the retries in the same trace have been fixed, so a backoff pause is not counted twice.

## Consequences

- A saving is only claimed when the request would actually finish earlier: shrinking a span that overlaps a longer one saves nothing, and the interface says so.
- Findings can overlap (two fixes may save less together than apart). The list is sorted by individual saving and each is labelled as an estimate.
