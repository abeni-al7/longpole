# 0008: Examples are recorded from a real demo shop, not written by hand

## Context

The site needs example traces that show every finding. Hand-written traces are too tidy: they lack the clock skew, the old HTTP semantic conventions and the odd span names that real instrumentation produces, and those were exactly what broke the first version of the analysis.

## Decision

`examples/shop` is a four-service FastAPI app (storefront, inventory, shipping, payments) instrumented with the stock OpenTelemetry Python packages. Its slow path makes a query per cart line, calls inventory and then shipping one after the other, and meets a payment provider that fails once. `record.py` starts the services against a local capture server, records a slow and a fixed checkout through Longpole's own ingest endpoint, and writes the OTLP JSON into `web/src/examples/`. The page labels them as recorded from the demo shop.

## Consequences

- The examples exercise the real ingest path and real instrumentation output.
- Re-recording changes the numbers slightly from run to run; nothing in the tests depends on them.
