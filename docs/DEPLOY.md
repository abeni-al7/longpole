# Deploying Longpole

Three pieces: the static site on Vercel, the capture API on Render, and its database on Neon. The site works without the API; only live capture needs it.

## Database (Neon)

Project `longpole` (Frankfurt, Postgres 17). As the project owner, run the statements in `server/internal/store/postgres.go` (`Schema`) once. They are idempotent. Then create the API's role with read and write access only:

```sql
-- what Neon's read_write role access grants on the public schema
grant select, insert, update, delete on all tables in schema public to longpole_api;
```

Check it cannot create tables: `select has_schema_privilege('longpole_api', 'public', 'CREATE')` must be false. Use the pooled connection string (host ending in `-pooler`) for the API.

A schema change is a manual step by the owner, before deploying code that needs it (ADR 0006).

## API (Render)

Web service `longpole-api`, Docker, Frankfurt, built from `projects/longpole/server` (context and Dockerfile both in that folder). Health check: `GET /api/health`.

| Variable | Value |
|---|---|
| `DATABASE_URL` | the `longpole_api` pooled connection string |
| `PUBLIC_URL` | `https://longpole-api.onrender.com` (used to build the ingest URL shown to users) |
| `ALLOWED_ORIGINS` | `https://longpole-traces.vercel.app` |
| `TRUSTED_PROXY_HOPS` | `1` (Render's proxy appends one address to `X-Forwarded-For`) |

Optional limits, with their defaults: `MAX_SPANS_PER_SESSION` 20000, `MAX_LIVE_SESSIONS` 500, `MAX_BODY_MB` 4, `MAX_INFLATED_MB` 16, `SESSIONS_PER_HOUR` 10 per client address, `EXPORTS_PER_MINUTE` 240 per session.

Run exactly one instance (ADR 0007). The free plan sleeps when idle; the first request after a pause takes up to a minute, and the page says so if it times out.

## Site (Vercel)

The site depends on the `core` workspace package, so it is built locally and the output is deployed as a static site:

```sh
npm install                                   # at projects/longpole
cd web
VITE_LONGPOLE_API=https://longpole-api.onrender.com npm run build
cp vercel.json dist/
cd dist && vercel deploy --prod --yes --name longpole-traces
```

`vercel.json` sets the security headers. Its CSP allows connections to the API's origin only; change both together if the API moves.
