# 0005: Live capture uses short-lived sessions with hashed bearer tokens

## Context

To see traces from a running service, the service's exporter has to send spans somewhere the page can read them. OpenTelemetry exporters can add a header but cannot do a login flow, and the people trying Longpole should not need an account.

## Decision

- `POST /api/sessions` creates a session and returns a token of the form `lp_<id>_<secret>` once. The server stores the SHA-256 of the whole token and compares hashes in constant time. The id part lets it find the session without scanning.
- The exporter sends `Authorization: Bearer <token>` to `/v1/traces`, OTLP over HTTP with protobuf or JSON, optionally gzipped. Bodies over the cap are refused before decoding; gzip is inflated through a counting reader with its own cap.
- When a session's 20,000-span cap is reached, the server answers with OTLP partial success and says how many spans were rejected, so exporters do not retry forever.
- The page reads the trace list and a server-sent event stream with `fetch`, so the token travels in a header and never in a URL. It is kept in `sessionStorage` for the tab only.
- Sessions and their spans are deleted after 24 hours by a sweep, or at once when ended.

## Consequences

- Anyone with the token can send spans to that session, which is the intent; it cannot read other sessions.
- A token in a shell history or CI log leaks for at most a day.
