# Longpole: architecture

Longpole has four parts. The analysis is one TypeScript package that runs in the browser and on the command line; a small Go server exists only so traces can be sent to a page.

```
 your services ── OTLP/HTTP (protobuf or JSON, bearer token) ──┐
                                                               ▼
                 ┌──────────────── Render (Docker) ────────────────┐
                 │ longpole-api (Go)                               │
                 │   sessions, size and rate limits, span cap      │
                 │   store: Postgres on Neon (memory locally)      │
                 │   SSE: "spans arrived" per session              │
                 └───────────────┬─────────────────────────────────┘
                                 │ trace list, one trace as OTLP JSON
 ┌──────────────── browser (Vercel, static) ───────────────────────┐
 │ web (React)                                                     │
 │   paste / drop / example / captured trace                       │
 │        └─▶ @longpole/core: read ─▶ tree ─▶ model ─▶ replay      │
 │                          ─▶ critical path ─▶ findings, slack    │
 └─────────────────────────────────────────────────────────────────┘

 CLI: node core/src/cli.ts trace.json ─▶ the same @longpole/core
```

## The pipeline (core/src)

1. **Read** (`read/`). OTLP JSON (one `TracesData` object or the collector's JSON Lines), Jaeger's JSON export and Zipkin v2 JSON become one `Trace` shape: spans with microsecond start and end times relative to the trace's first span. Input is capped at 64 MB and 50,000 spans before any work is done.
2. **Tree** (`tree.ts`). Spans are linked to their parents. Several roots get a synthetic root. A child that outlived its parent by more than a short tolerance is marked "not awaited" (detached), except a server span under the client call that reached it, which may end slightly later and is treated as clock skew (ADR 0003).
3. **Model** (`schedule.ts`). For every child the parent waited for, the model records which siblings it waited for (those that ended before it started, with transitive edges removed), the gap before it, and the parent's tail after its last child. This turns a recording into something that can be replayed (ADR 0002).
4. **Replay** (`schedule.ts`). Times are recomputed under a what-if: spans scaled, removed, gaps dropped, or groups started together. With no what-if the replay reproduces the recorded times.
5. **Critical path** (`critical.ts`). Walking back from the end of the root, always into the child that finished last, gives the chain the request waited on and how much of each span's own time is on it (ADR 0004).
6. **Findings and slack** (`findings.ts`, `schedule.ts`). Retries, repeated calls, calls made one after another, own work and errors on the path. Each finding carries the what-if that removes it, and its saving is the replayed total minus the recorded one. Slack is the backward pass of the critical path method over the replayed times.

## Where things run

| Part | Runs on | Talks to |
|---|---|---|
| Web | Vercel, static | Nothing, unless live capture is used; then the API |
| CLI | the user's machine | Nothing |
| API | Render, Docker, Frankfurt | Postgres on Neon |
| Demo shop | a laptop, when examples are re-recorded | the API (local) |

## Trust boundaries

- A pasted or dropped trace never leaves the browser. The site loads no third-party scripts and its CSP allows connections only to the API.
- The API accepts spans from anyone holding a session token. The token is shown once; the server keeps only its SHA-256 and compares in constant time (ADR 0005). Each session holds at most 20,000 spans and lives 24 hours.
- Request bodies are capped (4 MB compressed, 16 MB after gzip) before decoding. Exports are rate-limited per session; new sessions per client address.
- The API's database role can read and write Longpole's two tables and nothing else; the schema is created by the owner role (ADR 0006).
- Span attributes are shown as text and never as HTML.

## Decisions

| ADR | Decision |
|---|---|
| [0001](adr/0001-analysis-in-the-browser.md) | The analysis runs in the browser and the CLI from one TypeScript package |
| [0002](adr/0002-a-replay-model.md) | What-ifs are answered by replaying a model of who waited for whom |
| [0003](adr/0003-clock-skew.md) | Children are read inside their parent; small RPC overruns are skew |
| [0004](adr/0004-critical-path-and-savings.md) | The critical path follows the last-finishing child; savings come from replay |
| [0005](adr/0005-capture-sessions.md) | Live capture uses short-lived sessions with hashed bearer tokens |
| [0006](adr/0006-schema-owner-and-app-role.md) | The owner role creates the schema; the API role only reads and writes |
| [0007](adr/0007-one-instance.md) | One API instance, so rate limits and events live in memory |
| [0008](adr/0008-recorded-examples.md) | Examples are recorded from a real demo shop, not written by hand |
