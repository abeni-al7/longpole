package store

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/abeni-al7/cool-proj/projects/longpole/server/internal/otlp"
)

// Schema is created by the database owner once; the API's role only reads and
// writes rows (docs/adr/0006). Running it again is harmless.
const Schema = `
create table if not exists lp_sessions (
	id text primary key,
	token_hash bytea not null,
	created_at timestamptz not null default now(),
	expires_at timestamptz not null,
	span_count integer not null default 0
);
create index if not exists lp_sessions_expires on lp_sessions (expires_at);
create table if not exists lp_spans (
	session_id text not null references lp_sessions (id) on delete cascade,
	trace_id text not null,
	span_id text not null,
	parent_id text not null,
	name text not null,
	service text not null,
	start_ns bigint not null,
	end_ns bigint not null,
	body jsonb not null,
	resource jsonb not null,
	received_at timestamptz not null default now(),
	primary key (session_id, trace_id, span_id)
);`

type Postgres struct{ pool *pgxpool.Pool }

func NewPostgres(ctx context.Context, url string) (*Postgres, error) {
	cfg, err := pgxpool.ParseConfig(url)
	if err != nil {
		return nil, fmt.Errorf("database url: %w", err)
	}
	cfg.MaxConns = 8
	// Neon's pooler runs in transaction mode, where prepared statements cannot
	// follow a connection between transactions.
	cfg.ConnConfig.DefaultQueryExecMode = pgx.QueryExecModeExec
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return nil, err
	}
	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		return nil, err
	}
	return &Postgres{pool: pool}, nil
}

func (p *Postgres) Close() { p.pool.Close() }

func (p *Postgres) CreateSession(ctx context.Context, s Session) error {
	_, err := p.pool.Exec(ctx,
		`insert into lp_sessions (id, token_hash, created_at, expires_at) values ($1, $2, $3, $4)`,
		s.ID, s.TokenHash, s.CreatedAt, s.ExpiresAt)
	return err
}

func (p *Postgres) Session(ctx context.Context, id string) (Session, error) {
	var s Session
	err := p.pool.QueryRow(ctx,
		`select id, token_hash, created_at, expires_at, span_count from lp_sessions where id = $1`, id,
	).Scan(&s.ID, &s.TokenHash, &s.CreatedAt, &s.ExpiresAt, &s.SpanCount)
	if errors.Is(err, pgx.ErrNoRows) {
		return Session{}, ErrNotFound
	}
	return s, err
}

func (p *Postgres) AddSpans(ctx context.Context, sessionID string, spans []otlp.Span, maxSpans int) (int, error) {
	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck // a no-op after Commit

	// Locking the session row serialises concurrent exports to one session, so
	// the span cap holds.
	var count int
	err = tx.QueryRow(ctx, `select span_count from lp_sessions where id = $1 for update`, sessionID).Scan(&count)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, ErrNotFound
	}
	if err != nil {
		return 0, err
	}
	room := max(0, maxSpans-count)
	batch := spans
	if len(batch) > room {
		batch = batch[:room]
	}
	if len(batch) == 0 {
		return 0, ErrFull
	}

	cols := struct {
		trace, span, parent, name, service []string
		start, end                         []int64
		body, resource                     [][]byte
	}{}
	for _, s := range batch {
		cols.trace = append(cols.trace, s.TraceID)
		cols.span = append(cols.span, s.SpanID)
		cols.parent = append(cols.parent, s.ParentID)
		cols.name = append(cols.name, s.Name)
		cols.service = append(cols.service, s.Service)
		cols.start = append(cols.start, int64(s.StartNs))
		cols.end = append(cols.end, int64(s.EndNs))
		cols.body = append(cols.body, s.Body)
		cols.resource = append(cols.resource, s.Resource)
	}
	tag, err := tx.Exec(ctx, `
		insert into lp_spans (session_id, trace_id, span_id, parent_id, name, service, start_ns, end_ns, body, resource)
		select $1, t, s, p, n, sv, st, en, b::jsonb, r::jsonb
		from unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::bigint[], $8::bigint[], $9::text[], $10::text[])
			as x(t, s, p, n, sv, st, en, b, r)
		on conflict do nothing`,
		sessionID, cols.trace, cols.span, cols.parent, cols.name, cols.service, cols.start, cols.end,
		bytesToStrings(cols.body), bytesToStrings(cols.resource))
	if err != nil {
		return 0, err
	}
	if _, err := tx.Exec(ctx, `update lp_sessions set span_count = span_count + $2 where id = $1`,
		sessionID, tag.RowsAffected()); err != nil {
		return 0, err
	}
	return len(batch), tx.Commit(ctx)
}

func (p *Postgres) Traces(ctx context.Context, sessionID string, limit int) ([]TraceSummary, error) {
	rows, err := p.pool.Query(ctx, `
		select trace_id, count(*), min(start_ns), max(end_ns), max(received_at),
			(array_agg(name order by (parent_id = '') desc, start_ns))[1],
			(array_agg(service order by (parent_id = '') desc, start_ns))[1]
		from lp_spans where session_id = $1
		group by trace_id
		order by max(received_at) desc
		limit $2`, sessionID, limit)
	if err != nil {
		return nil, err
	}
	out, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (TraceSummary, error) {
		var t TraceSummary
		err := r.Scan(&t.TraceID, &t.Spans, &t.StartNs, &t.EndNs, &t.LastSeen, &t.RootName, &t.RootService)
		summarize(&t)
		return t, err
	})
	if out == nil {
		out = []TraceSummary{}
	}
	return out, err
}

func (p *Postgres) Trace(ctx context.Context, sessionID, traceID string) ([]otlp.StoredResource, error) {
	rows, err := p.pool.Query(ctx,
		`select resource::text, body::text from lp_spans where session_id = $1 and trace_id = $2 order by start_ns`,
		sessionID, traceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var pairs [][2][]byte
	for rows.Next() {
		var resource, body string
		if err := rows.Scan(&resource, &body); err != nil {
			return nil, err
		}
		pairs = append(pairs, [2][]byte{[]byte(resource), []byte(body)})
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(pairs) == 0 {
		return nil, ErrNotFound
	}
	return group(func(yield func(resource, body []byte)) {
		for _, p := range pairs {
			yield(p[0], p[1])
		}
	}), nil
}

func (p *Postgres) DeleteSession(ctx context.Context, id string) error {
	_, err := p.pool.Exec(ctx, `delete from lp_sessions where id = $1`, id)
	return err
}

func (p *Postgres) DeleteExpired(ctx context.Context, now time.Time) (int, error) {
	tag, err := p.pool.Exec(ctx, `delete from lp_sessions where expires_at < $1`, now)
	return int(tag.RowsAffected()), err
}

func (p *Postgres) LiveSessions(ctx context.Context, now time.Time) (int, error) {
	var n int
	err := p.pool.QueryRow(ctx, `select count(*) from lp_sessions where expires_at > $1`, now).Scan(&n)
	return n, err
}

func bytesToStrings(bs [][]byte) []string {
	out := make([]string, len(bs))
	for i, b := range bs {
		out[i] = string(b)
	}
	return out
}
