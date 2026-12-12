# 0006: The owner role creates the schema; the API role only reads and writes

## Context

If the API's database user could create and drop tables, a bug or an injection would reach further than the two tables Longpole needs.

## Decision

The schema (`lp_sessions`, `lp_spans`) is created once by the Neon project owner from `store.Schema`. The API connects as `longpole_api`, which has `SELECT, INSERT, UPDATE, DELETE` on those tables and no `CREATE` on the schema. The API runs the schema statements at start only when told to (local development). Queries use pgx's simple-exec mode because Neon's pooler does not keep prepared statements between transactions.

## Consequences

- A schema change is a deliberate step by the owner, written down in DEPLOY.md.
- The span cap is enforced in the same transaction that inserts spans, with the session row locked, so two exporters cannot both slip past it.
