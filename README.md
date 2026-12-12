# Longpole

Longpole shows the chain of work a slow request actually waited on, and answers the question that comes before any optimisation: if I make this call faster, how much faster does the request get?

Most spans in a distributed trace overlap with something longer, so speeding them up changes nothing a user can feel. The time is decided by one chain, the critical path: the long pole in the tent. Trace viewers draw every span as a bar and leave you to work out which ones matter. Longpole finds that chain, then replays the trace with any span made faster, so you see the new total and whether the long pole moved to another branch. It also points at the usual suspects (retries, a query per row, calls made one after another that could have run together) with the time each fix would save.

**Try it:** [longpole-traces.vercel.app](https://longpole-traces.vercel.app). Open the slow checkout example, paste a trace, or start a live capture and point your own service at it.

![Longpole: a waterfall with the critical path in red, findings with their savings on the right, and a what-if replay moving the bars](docs/media/longpole-demo.gif)

[Full-quality demo video (mp4)](docs/media/longpole-demo.mp4)

## What it reads

- OTLP JSON: a `TracesData` object, or the OpenTelemetry collector's file exporter output (JSON Lines).
- Jaeger's "Download JSON" export.
- Zipkin v2 JSON.

A pasted or dropped trace is read in the browser and never uploaded.

## Live capture

Start a session on the site and set these in your service's environment (any OpenTelemetry SDK or collector):

```sh
OTEL_EXPORTER_OTLP_TRACES_ENDPOINT=https://longpole-api.onrender.com/v1/traces
OTEL_EXPORTER_OTLP_TRACES_HEADERS=Authorization=Bearer lp_...
OTEL_EXPORTER_OTLP_TRACES_PROTOCOL=http/protobuf
```

Traces appear on the page as they arrive. A session holds up to 20,000 spans and is deleted after 24 hours, or when you end it.

## From the command line

```sh
npm install
node core/src/cli.ts --markdown web/src/examples/slow-checkout.json
```

```
### Longpole: storefront POST /checkout took 405 ms

Time on the critical path by service: payments 156 ms (38%), storefront 149 ms (37%), shipping 61.7 ms (15%), inventory 38.3 ms (9%).

1. 1 failed attempt before storefront POST /charge succeeded (about 93.8 ms).
2. 2 calls ran one after another (about 47.9 ms).
3. The same query ran 10 times in a row (about 40 ms).
4. storefront POST /checkout spent 22.2 ms on its own work (about 22.2 ms).
```

The Markdown is the same summary the site copies for an issue or pull request.

## How the estimates work

A trace records when things happened, not why. Longpole assumes each call waited for the calls that finished before it started, and that the gaps between them (connection setup, a retry's backoff) keep their length. Under that model it can replay the trace with a span shortened or removed and recompute every time. Every saving on the page is a replay, never a sum of durations, so making a call faster that overlaps a longer one saves nothing, and Longpole says so. [ADR 0002](docs/adr/0002-a-replay-model.md) explains the model and where it can be wrong; [ADR 0003](docs/adr/0003-clock-skew.md) covers clocks that disagree between hosts.

## Run it locally

Needs Node 22.18 or later (it runs the TypeScript directly) and Go 1.26; the demo shop needs Python 3.13 with [uv](https://docs.astral.sh/uv/).

```sh
npm install
cd server && go run ./cmd/longpole-api          # capture API on :8791, in-memory store
cd web && npm run dev                            # http://localhost:5173, proxies /api to :8791
```

Set `DATABASE_URL` to keep captured spans in Postgres instead of memory. To re-record the example traces from the demo shop:

```sh
cd examples/shop && uv run python record.py http://127.0.0.1:8791 ../../web/src/examples
```

## How it's built

| Part | Stack | Where |
|---|---|---|
| Analysis and CLI | TypeScript, no dependencies | `core` |
| Website | React 19, Vite | `web`, static on Vercel |
| Capture API | Go, OTLP protobuf and JSON, server-sent events | `server`, Docker on Render |
| Captured spans | Postgres on Neon | `lp_sessions`, `lp_spans` |
| Example traces | FastAPI services with OpenTelemetry | `examples/shop` |

[docs/SPEC.md](docs/SPEC.md) is the spec, [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) shows how the parts fit, and [docs/adr](docs/adr) has the decisions: the replay model, clock skew, how savings are measured, capture tokens, and the database role. [docs/DEPLOY.md](docs/DEPLOY.md) covers the hosting.

## Tests

```sh
cd core && npx vitest run        # readers, tree, replay, critical path, findings, slack
cd web && npx vitest run         # axis ticks, service colours
cd server && go test ./...       # API, limits, tokens, OTLP decoding; Postgres store with TEST_DATABASE_URL
```
