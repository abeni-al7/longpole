package api

import (
	"bufio"
	"bytes"
	"compress/gzip"
	"context"
	"encoding/hex"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	commonpb "go.opentelemetry.io/proto/otlp/common/v1"
	resourcepb "go.opentelemetry.io/proto/otlp/resource/v1"
	tracepb "go.opentelemetry.io/proto/otlp/trace/v1"
	"google.golang.org/protobuf/proto"

	"github.com/abeni-al7/cool-proj/projects/longpole/server/internal/store"
)

const origin = "https://longpole.example"

func newServer(t *testing.T, tweak func(*Config)) *httptest.Server {
	t.Helper()
	cfg := Config{
		AllowedOrigins: []string{origin}, PublicURL: "https://api.example", SessionTTL: time.Hour,
		MaxSpansPerSession: 100, MaxLiveSessions: 50, MaxBodyBytes: 1 << 20, MaxInflatedBytes: 4 << 20,
		SessionsPerHour: 5, ExportsPerMinute: 100, StreamsPerSession: 2, Version: "test",
	}
	if tweak != nil {
		tweak(&cfg)
	}
	srv := httptest.NewServer(New(cfg, store.NewMemory(), slog.New(slog.NewTextHandler(io.Discard, nil))).Handler())
	t.Cleanup(srv.Close)
	return srv
}

func createSession(t *testing.T, srv *httptest.Server) sessionResponse {
	t.Helper()
	resp, err := http.Post(srv.URL+"/api/sessions", "application/json", nil)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusCreated {
		t.Fatalf("create session: %d", resp.StatusCode)
	}
	var s sessionResponse
	if err := json.NewDecoder(resp.Body).Decode(&s); err != nil {
		t.Fatal(err)
	}
	return s
}

const traceHex = "5b8efff798038103d269b633813fc60c"

func jsonExport(spans int) []byte {
	var list []string
	for i := range spans {
		list = append(list, `{"traceId":"`+traceHex+`","spanId":"`+hex.EncodeToString([]byte{0, 0, 0, 0, 0, 0, 1, byte(i + 1)})+`","name":"GET /items","kind":2,"startTimeUnixNano":"1700000000000000000","endTimeUnixNano":"1700000000250000000"}`)
	}
	return []byte(`{"resourceSpans":[{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"shop"}}]},"scopeSpans":[{"spans":[` + strings.Join(list, ",") + `]}]}]}`)
}

func do(t *testing.T, method, url, token, contentType string, body []byte, header map[string]string) *http.Response {
	t.Helper()
	req, _ := http.NewRequest(method, url, bytes.NewReader(body))
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	for k, v := range header {
		req.Header.Set(k, v)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { resp.Body.Close() })
	return resp
}

func TestJSONExportRoundTrip(t *testing.T) {
	srv := newServer(t, nil)
	s := createSession(t, srv)
	if !strings.HasPrefix(s.Token, "lp_"+s.ID+"_") || s.IngestURL != "https://api.example/v1/traces" {
		t.Fatalf("unexpected session %+v", s)
	}
	resp := do(t, "POST", srv.URL+"/v1/traces", s.Token, "application/json", jsonExport(2), nil)
	if resp.StatusCode != 200 {
		t.Fatalf("export: %d", resp.StatusCode)
	}
	if b, _ := io.ReadAll(resp.Body); string(b) != "{}" {
		t.Fatalf("export response %q", b)
	}

	list := do(t, "GET", srv.URL+"/api/sessions/"+s.ID+"/traces", s.Token, "", nil, nil)
	var traces struct {
		Traces []store.TraceSummary `json:"traces"`
	}
	json.NewDecoder(list.Body).Decode(&traces)
	if len(traces.Traces) != 1 || traces.Traces[0].Spans != 2 || traces.Traces[0].DurationUs != 250000 {
		t.Fatalf("traces %+v", traces.Traces)
	}

	got := do(t, "GET", srv.URL+"/api/sessions/"+s.ID+"/traces/"+traceHex, s.Token, "", nil, nil)
	body, _ := io.ReadAll(got.Body)
	if !strings.Contains(string(body), `"traceId":"`+traceHex+`"`) || !strings.Contains(string(body), `"stringValue":"shop"`) {
		t.Fatalf("trace body does not use hex ids: %s", body)
	}
}

func TestGzipProtobufExport(t *testing.T) {
	srv := newServer(t, nil)
	s := createSession(t, srv)
	traceID, _ := hex.DecodeString(traceHex)
	req := &tracepb.TracesData{ResourceSpans: []*tracepb.ResourceSpans{{
		Resource: &resourcepb.Resource{Attributes: []*commonpb.KeyValue{{Key: "service.name", Value: &commonpb.AnyValue{Value: &commonpb.AnyValue_StringValue{StringValue: "payments"}}}}},
		ScopeSpans: []*tracepb.ScopeSpans{{Spans: []*tracepb.Span{{
			TraceId: traceID, SpanId: []byte{1, 2, 3, 4, 5, 6, 7, 8}, Name: "charge",
			StartTimeUnixNano: 1700000000000000000, EndTimeUnixNano: 1700000000100000000,
		}}}},
	}}}
	raw, _ := proto.Marshal(req)
	var zipped bytes.Buffer
	zw := gzip.NewWriter(&zipped)
	zw.Write(raw)
	zw.Close()
	resp := do(t, "POST", srv.URL+"/v1/traces", s.Token, "application/x-protobuf", zipped.Bytes(), map[string]string{"Content-Encoding": "gzip"})
	if resp.StatusCode != 200 || resp.Header.Get("Content-Type") != "application/x-protobuf" {
		t.Fatalf("export: %d %s", resp.StatusCode, resp.Header.Get("Content-Type"))
	}
	got := do(t, "GET", srv.URL+"/api/sessions/"+s.ID+"/traces/"+traceHex, s.Token, "", nil, nil)
	body, _ := io.ReadAll(got.Body)
	if !strings.Contains(string(body), `"spanId":"0102030405060708"`) {
		t.Fatalf("stored span: %s", body)
	}
}

func TestRefusesBadTokensAndOtherSessions(t *testing.T) {
	srv := newServer(t, nil)
	a, b := createSession(t, srv), createSession(t, srv)
	for name, token := range map[string]string{
		"none":         "",
		"garbage":      "hello",
		"wrong secret": a.Token[:len(a.Token)-4] + "AAAA",
	} {
		if resp := do(t, "POST", srv.URL+"/v1/traces", token, "application/json", jsonExport(1), nil); resp.StatusCode != 401 {
			t.Errorf("%s: export got %d", name, resp.StatusCode)
		}
	}
	// B's token cannot read A's session.
	if resp := do(t, "GET", srv.URL+"/api/sessions/"+a.ID+"/traces", b.Token, "", nil, nil); resp.StatusCode != 401 {
		t.Fatalf("cross-session read got %d", resp.StatusCode)
	}
}

func TestSpanCapReturnsPartialSuccess(t *testing.T) {
	srv := newServer(t, func(c *Config) { c.MaxSpansPerSession = 3 })
	s := createSession(t, srv)
	resp := do(t, "POST", srv.URL+"/v1/traces", s.Token, "application/json", jsonExport(5), nil)
	body, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != 200 || !strings.Contains(string(body), `"rejectedSpans":"2"`) {
		t.Fatalf("partial: %d %s", resp.StatusCode, body)
	}
	// Retrying spans already stored is fine and costs nothing.
	resp = do(t, "POST", srv.URL+"/v1/traces", s.Token, "application/json", jsonExport(3), nil)
	if body, _ := io.ReadAll(resp.Body); resp.StatusCode != 200 || string(body) != "{}" {
		t.Fatalf("retry of stored spans: %d %s", resp.StatusCode, body)
	}
}

func TestRefusesGzipBombsAndOtherMediaTypes(t *testing.T) {
	srv := newServer(t, func(c *Config) { c.MaxInflatedBytes = 64 << 10 })
	s := createSession(t, srv)
	var zipped bytes.Buffer
	zw := gzip.NewWriter(&zipped)
	zw.Write(bytes.Repeat([]byte(" "), 1<<20))
	zw.Close()
	if resp := do(t, "POST", srv.URL+"/v1/traces", s.Token, "application/json", zipped.Bytes(), map[string]string{"Content-Encoding": "gzip"}); resp.StatusCode != 413 {
		t.Fatalf("gzip bomb got %d", resp.StatusCode)
	}
	if resp := do(t, "POST", srv.URL+"/v1/traces", s.Token, "text/plain", []byte("hi"), nil); resp.StatusCode != 415 {
		t.Fatalf("text/plain got %d", resp.StatusCode)
	}
	if resp := do(t, "POST", srv.URL+"/v1/traces", s.Token, "application/json", []byte(`{"resourceSpans":[{"scopeSpans":[{"spans":[{"traceId":"zz","spanId":"01"}]}]}]}`), nil); resp.StatusCode != 400 {
		t.Fatalf("bad ids got %d", resp.StatusCode)
	}
}

func TestSessionCreationIsRateLimitedAndCORSIsScoped(t *testing.T) {
	srv := newServer(t, func(c *Config) { c.SessionsPerHour = 2 })
	createSession(t, srv)
	createSession(t, srv)
	resp, _ := http.Post(srv.URL+"/api/sessions", "application/json", nil)
	resp.Body.Close()
	if resp.StatusCode != 429 || resp.Header.Get("Retry-After") == "" {
		t.Fatalf("third session got %d", resp.StatusCode)
	}
	ok := do(t, "GET", srv.URL+"/api/health", "", "", nil, map[string]string{"Origin": origin})
	evil := do(t, "GET", srv.URL+"/api/health", "", "", nil, map[string]string{"Origin": "https://evil.example"})
	if ok.Header.Get("Access-Control-Allow-Origin") != origin || evil.Header.Get("Access-Control-Allow-Origin") != "" {
		t.Fatal("CORS must answer only the allowed origin")
	}
}

func TestEventStreamAnnouncesNewSpans(t *testing.T) {
	srv := newServer(t, nil)
	s := createSession(t, srv)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	req, _ := http.NewRequestWithContext(ctx, "GET", srv.URL+"/api/sessions/"+s.ID+"/events", nil)
	req.Header.Set("Authorization", "Bearer "+s.Token)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	lines := bufio.NewScanner(resp.Body)
	lines.Scan() // ": connected"
	do(t, "POST", srv.URL+"/v1/traces", s.Token, "application/json", jsonExport(1), nil)
	for lines.Scan() {
		if strings.HasPrefix(lines.Text(), "data: ") {
			if !strings.Contains(lines.Text(), traceHex) {
				t.Fatalf("event %q", lines.Text())
			}
			return
		}
	}
	t.Fatal("no event arrived")
}
