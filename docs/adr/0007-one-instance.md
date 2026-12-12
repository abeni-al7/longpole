# 0007: One API instance, so rate limits and events live in memory

## Context

The API needs rate limits and a way to tell open pages that spans arrived. Both can be done with Redis or Postgres `LISTEN/NOTIFY`, which adds another service or long-held connections through a pooler that does not support them.

## Decision

The API runs as one instance. Rate limits are fixed windows in a map; the event broker is a map from session to subscriber channels. Client addresses come from `X-Forwarded-For`, trusting exactly as many hops as `TRUSTED_PROXY_HOPS` says (1 on Render).

## Consequences

- A restart forgets rate-limit windows and drops open event streams; the page reconnects and refetches the list.
- Running two instances would need the broker moved to Postgres or Redis. The broker and limiter are small interfaces in their own files so that change stays local.
