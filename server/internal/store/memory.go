package store

import (
	"context"
	"encoding/json"
	"sort"
	"sync"
	"time"

	"github.com/abeni-al7/cool-proj/projects/longpole/server/internal/otlp"
)

// Memory is the store for local runs and tests: everything is lost on restart.
type Memory struct {
	mu       sync.Mutex
	sessions map[string]*Session
	spans    map[string]map[string]memSpan // session -> trace/span -> span
}

type memSpan struct {
	otlp.Span
	received time.Time
}

func NewMemory() *Memory {
	return &Memory{sessions: map[string]*Session{}, spans: map[string]map[string]memSpan{}}
}

func (m *Memory) CreateSession(_ context.Context, s Session) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	copied := s
	m.sessions[s.ID] = &copied
	m.spans[s.ID] = map[string]memSpan{}
	return nil
}

func (m *Memory) Session(_ context.Context, id string) (Session, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	s, ok := m.sessions[id]
	if !ok {
		return Session{}, ErrNotFound
	}
	return *s, nil
}

func (m *Memory) AddSpans(_ context.Context, sessionID string, spans []otlp.Span, maxSpans int) (int, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	s, ok := m.sessions[sessionID]
	if !ok {
		return 0, ErrNotFound
	}
	stored := m.spans[sessionID]
	accepted := 0
	now := time.Now()
	for _, sp := range spans {
		key := sp.TraceID + "/" + sp.SpanID
		if _, dup := stored[key]; dup {
			accepted++
			continue
		}
		if s.SpanCount >= maxSpans {
			break
		}
		stored[key] = memSpan{Span: sp, received: now}
		s.SpanCount++
		accepted++
	}
	if accepted == 0 && len(spans) > 0 {
		return 0, ErrFull
	}
	return accepted, nil
}

func (m *Memory) Traces(_ context.Context, sessionID string, limit int) ([]TraceSummary, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	by := map[string]*TraceSummary{}
	rootStart := map[string]int64{}
	for _, sp := range m.spans[sessionID] {
		t, ok := by[sp.TraceID]
		if !ok {
			t = &TraceSummary{TraceID: sp.TraceID, StartNs: int64(sp.StartNs), EndNs: int64(sp.EndNs)}
			by[sp.TraceID] = t
		}
		t.Spans++
		t.StartNs = min(t.StartNs, int64(sp.StartNs))
		t.EndNs = max(t.EndNs, int64(sp.EndNs))
		if sp.received.After(t.LastSeen) {
			t.LastSeen = sp.received
		}
		if prev, seen := rootStart[sp.TraceID]; sp.ParentID == "" && (!seen || int64(sp.StartNs) < prev) {
			rootStart[sp.TraceID] = int64(sp.StartNs)
			t.RootName, t.RootService = sp.Name, sp.Service
		}
	}
	out := make([]TraceSummary, 0, len(by))
	for _, t := range by {
		summarize(t)
		out = append(out, *t)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].LastSeen.After(out[j].LastSeen) })
	if len(out) > limit {
		out = out[:limit]
	}
	return out, nil
}

func (m *Memory) Trace(_ context.Context, sessionID, traceID string) ([]otlp.StoredResource, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	var spans []memSpan
	for _, sp := range m.spans[sessionID] {
		if sp.TraceID == traceID {
			spans = append(spans, sp)
		}
	}
	if len(spans) == 0 {
		return nil, ErrNotFound
	}
	sort.Slice(spans, func(i, j int) bool { return spans[i].StartNs < spans[j].StartNs })
	return group(func(yield func(resource, body []byte)) {
		for _, sp := range spans {
			yield(sp.Resource, sp.Body)
		}
	}), nil
}

func (m *Memory) DeleteSession(_ context.Context, id string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	delete(m.sessions, id)
	delete(m.spans, id)
	return nil
}

func (m *Memory) DeleteExpired(_ context.Context, now time.Time) (int, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	n := 0
	for id, s := range m.sessions {
		if now.After(s.ExpiresAt) {
			delete(m.sessions, id)
			delete(m.spans, id)
			n++
		}
	}
	return n, nil
}

func (m *Memory) LiveSessions(_ context.Context, now time.Time) (int, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	n := 0
	for _, s := range m.sessions {
		if now.Before(s.ExpiresAt) {
			n++
		}
	}
	return n, nil
}

// group collects spans under their resources, in the order the resources first
// appear.
func group(each func(yield func(resource, body []byte))) []otlp.StoredResource {
	var out []otlp.StoredResource
	index := map[string]int{}
	each(func(resource, body []byte) {
		key := string(resource)
		i, ok := index[key]
		if !ok {
			i = len(out)
			index[key] = i
			out = append(out, otlp.StoredResource{Resource: json.RawMessage(resource)})
		}
		out[i].Spans = append(out[i].Spans, json.RawMessage(body))
	})
	return out
}
