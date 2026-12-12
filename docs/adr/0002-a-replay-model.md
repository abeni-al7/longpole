# 0002: What-ifs are answered by replaying a model of who waited for whom

## Context

A trace says when each span started and ended, not why. To answer "how much faster if this span were faster", something has to say what else would move. Profilers for single processes have the call stack; a distributed trace has only timing.

## Decision

Longpole infers a dependency model from the timing, the same inference critical-path tools make:

- A child waits for its parent to start and for the siblings that ended before it started (only the latest ones; edges already implied by others are dropped).
- The time between the last of those and the child's start is a gap that stays the same length (connection setup, serialisation, a backoff).
- A parent ends a fixed tail after its last waited child.
- A span's own time is its gaps plus its tail, or its whole duration if it called nothing.

A what-if can scale a span's own time, remove spans with everything under them, drop particular gaps, or start a group of siblings together. The replay walks the tree once in order and recomputes every start and end. With no what-if it reproduces the recording exactly, which the tests check.

## Consequences

- Two calls that ran back to back by coincidence are treated as dependent. That is why the interface says "if" and shows what moved, and why the assumption is written under the findings.
- Making a parent faster only shrinks its own time; its calls keep their lengths. That matches what an engineer can actually change.
- The same model gives slack (how late a span could finish without delaying the request) by a backward pass over the replayed times.
