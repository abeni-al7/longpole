// Package store keeps capture sessions and the spans sent to them for 24 hours.
package store

import (
	"context"
	"errors"
	"time"

	"github.com/abeni-al7/cool-proj/projects/longpole/server/internal/otlp"
)

var (
	ErrNotFound = errors.New("not found")
	// The session already holds as many spans as it may.
	ErrFull = errors.New("session is full")
)

type Session struct {
	ID        string
	TokenHash []byte
	CreatedAt time.Time
	ExpiresAt time.Time
	SpanCount int
}

type TraceSummary struct {
	TraceID     string    `json:"traceId"`
	RootName    string    `json:"rootName"`
	RootService string    `json:"rootService"`
	Spans       int       `json:"spans"`
	StartNs     int64     `json:"-"`
	EndNs       int64     `json:"-"`
	DurationUs  float64   `json:"durationMicros"`
	LastSeen    time.Time `json:"lastSeen"`
}

type Store interface {
	CreateSession(ctx context.Context, s Session) error
	Session(ctx context.Context, id string) (Session, error)
	// AddSpans stores spans until the session holds maxSpans and returns how many
	// were accepted. Spans already stored (exporters retry) are accepted again
	// without being counted twice.
	AddSpans(ctx context.Context, sessionID string, spans []otlp.Span, maxSpans int) (int, error)
	Traces(ctx context.Context, sessionID string, limit int) ([]TraceSummary, error)
	Trace(ctx context.Context, sessionID, traceID string) ([]otlp.StoredResource, error)
	DeleteSession(ctx context.Context, id string) error
	DeleteExpired(ctx context.Context, now time.Time) (int, error)
	LiveSessions(ctx context.Context, now time.Time) (int, error)
}

func summarize(t *TraceSummary) {
	t.DurationUs = float64(t.EndNs-t.StartNs) / 1000
}
