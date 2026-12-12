package store

import (
	"context"
	"os"
	"testing"
	"time"

	"github.com/abeni-al7/cool-proj/projects/longpole/server/internal/otlp"
)

// Runs against a real Postgres when TEST_DATABASE_URL is set; skipped otherwise.
func TestPostgresStore(t *testing.T) {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	ctx := context.Background()
	pg, err := NewPostgres(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer pg.Close()
	if _, err := pg.pool.Exec(ctx, Schema); err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	id := "test" + now.Format("150405.000000")
	if err := pg.CreateSession(ctx, Session{ID: id, TokenHash: []byte{1}, CreatedAt: now, ExpiresAt: now.Add(time.Minute)}); err != nil {
		t.Fatal(err)
	}
	defer pg.DeleteSession(ctx, id)

	span := func(sid, parent string, start uint64) otlp.Span {
		return otlp.Span{TraceID: "t1", SpanID: sid, ParentID: parent, Name: "op-" + sid, Service: "svc",
			StartNs: start, EndNs: start + 1000, Body: []byte(`{"spanId":"` + sid + `"}`), Resource: []byte(`{"attributes":[]}`)}
	}
	n, err := pg.AddSpans(ctx, id, []otlp.Span{span("b", "a", 20), span("a", "", 10), span("c", "a", 30)}, 2)
	if err != nil || n != 2 {
		t.Fatalf("add: %d %v", n, err)
	}
	if _, err := pg.AddSpans(ctx, id, []otlp.Span{span("c", "a", 30)}, 2); err != ErrFull {
		t.Fatalf("over the cap: %v", err)
	}
	traces, err := pg.Traces(ctx, id, 10)
	if err != nil || len(traces) != 1 || traces[0].Spans != 2 || traces[0].RootName != "op-a" {
		t.Fatalf("traces %+v %v", traces, err)
	}
	groups, err := pg.Trace(ctx, id, "t1")
	if err != nil || len(groups) != 1 || len(groups[0].Spans) != 2 || string(groups[0].Spans[0]) != `{"spanId": "a"}` {
		t.Fatalf("trace %+v %v", groups, err)
	}
	if n, _ := pg.DeleteExpired(ctx, now.Add(2*time.Minute)); n < 1 {
		t.Fatal("expired session was not deleted")
	}
}
