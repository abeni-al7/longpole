// Package api serves capture sessions: an OTLP/HTTP endpoint that any
// OpenTelemetry SDK or collector can export to, and the endpoints the page reads
// traces back from. The analysis never runs here; the server only keeps spans.
package api

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base32"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"mime"
	"net/http"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/abeni-al7/cool-proj/projects/longpole/server/internal/otlp"
	"github.com/abeni-al7/cool-proj/projects/longpole/server/internal/store"
)

type Config struct {
	AllowedOrigins     []string
	PublicURL          string // where SDKs reach this server, for the ingest URL shown to people
	TrustedProxyHops   int
	SessionTTL         time.Duration
	MaxSpansPerSession int
	MaxLiveSessions    int
	MaxBodyBytes       int64 // compressed, as sent
	MaxInflatedBytes   int64 // after gzip
	SessionsPerHour    int   // per client address
	ExportsPerMinute   int   // per session
	StreamsPerSession  int
	Version            string
}

type Server struct {
	cfg      Config
	store    store.Store
	broker   *Broker
	sessions *Limiter
	exports  *Limiter
	reads    *Limiter
	log      *slog.Logger
	now      func() time.Time
}

func New(cfg Config, st store.Store, log *slog.Logger) *Server {
	return &Server{
		cfg:      cfg,
		store:    st,
		broker:   NewBroker(),
		sessions: NewLimiter(cfg.SessionsPerHour, time.Hour),
		exports:  NewLimiter(cfg.ExportsPerMinute, time.Minute),
		reads:    NewLimiter(300, time.Minute),
		log:      log,
		now:      time.Now,
	}
}

func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", s.health)
	mux.HandleFunc("POST /api/sessions", s.createSession)
	mux.HandleFunc("DELETE /api/sessions/{id}", s.withSession(s.deleteSession))
	mux.HandleFunc("GET /api/sessions/{id}/traces", s.withSession(s.listTraces))
	mux.HandleFunc("GET /api/sessions/{id}/traces/{trace}", s.withSession(s.getTrace))
	mux.HandleFunc("GET /api/sessions/{id}/events", s.withSession(s.events))
	mux.HandleFunc("OPTIONS /api/", s.preflight)
	mux.HandleFunc("POST /v1/traces", s.export)
	return s.headers(mux)
}

// Sweep deletes expired sessions and their spans until ctx ends.
func (s *Server) Sweep(ctx context.Context, every time.Duration) {
	t := time.NewTicker(every)
	defer t.Stop()
	for {
		if n, err := s.store.DeleteExpired(ctx, s.now()); err != nil {
			s.log.Error("sweep", "err", err)
		} else if n > 0 {
			s.log.Info("sweep", "deleted_sessions", n)
		}
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
	}
}

func (s *Server) headers(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Cache-Control", "no-store")
		h.Set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
		if strings.HasPrefix(r.URL.Path, "/api/") {
			if origin := r.Header.Get("Origin"); origin != "" && slices.Contains(s.cfg.AllowedOrigins, origin) {
				h.Set("Access-Control-Allow-Origin", origin)
				h.Set("Vary", "Origin")
			}
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) preflight(w http.ResponseWriter, r *http.Request) {
	if slices.Contains(s.cfg.AllowedOrigins, r.Header.Get("Origin")) {
		h := w.Header()
		h.Set("Access-Control-Allow-Methods", "GET, POST, DELETE")
		h.Set("Access-Control-Allow-Headers", "Authorization, Content-Type")
		h.Set("Access-Control-Max-Age", "600")
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) health(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "version": s.cfg.Version})
}

// Sessions

type sessionResponse struct {
	ID        string    `json:"id"`
	Token     string    `json:"token"`
	IngestURL string    `json:"ingestUrl"`
	ExpiresAt time.Time `json:"expiresAt"`
	MaxSpans  int       `json:"maxSpans"`
}

var idEncoding = base32.StdEncoding.WithPadding(base32.NoPadding)

func (s *Server) createSession(w http.ResponseWriter, r *http.Request) {
	now := s.now()
	if ok, wait := s.sessions.Allow(clientIP(r, s.cfg.TrustedProxyHops), now); !ok {
		tooMany(w, wait, "You have started many capture sessions in the last hour. Try again later.")
		return
	}
	live, err := s.store.LiveSessions(r.Context(), now)
	if err != nil {
		s.fail(w, err)
		return
	}
	if live >= s.cfg.MaxLiveSessions {
		writeProblem(w, http.StatusServiceUnavailable, "Capture is at capacity right now. Try again in a while, or paste a trace file instead.")
		return
	}
	id := strings.ToLower(idEncoding.EncodeToString(random(10)))
	secret := base64.RawURLEncoding.EncodeToString(random(32))
	hash := sha256.Sum256([]byte(secret))
	session := store.Session{ID: id, TokenHash: hash[:], CreatedAt: now, ExpiresAt: now.Add(s.cfg.SessionTTL)}
	if err := s.store.CreateSession(r.Context(), session); err != nil {
		s.fail(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, sessionResponse{
		ID:        id,
		Token:     "lp_" + id + "_" + secret,
		IngestURL: strings.TrimRight(s.cfg.PublicURL, "/") + "/v1/traces",
		ExpiresAt: session.ExpiresAt,
		MaxSpans:  s.cfg.MaxSpansPerSession,
	})
}

var tokenPattern = regexp.MustCompile(`^lp_([a-z2-7]{16})_([A-Za-z0-9_-]{43})$`)

// authenticate finds the session a bearer token belongs to. The secret is never
// stored; its hash is compared in constant time.
func (s *Server) authenticate(r *http.Request) (store.Session, bool) {
	header := r.Header.Get("Authorization")
	token, ok := strings.CutPrefix(header, "Bearer ")
	if !ok {
		return store.Session{}, false
	}
	m := tokenPattern.FindStringSubmatch(strings.TrimSpace(token))
	if m == nil {
		return store.Session{}, false
	}
	session, err := s.store.Session(r.Context(), m[1])
	if err != nil || s.now().After(session.ExpiresAt) {
		return store.Session{}, false
	}
	hash := sha256.Sum256([]byte(m[2]))
	if subtle.ConstantTimeCompare(hash[:], session.TokenHash) != 1 {
		return store.Session{}, false
	}
	return session, true
}

func (s *Server) withSession(next func(http.ResponseWriter, *http.Request, store.Session)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if ok, wait := s.reads.Allow(clientIP(r, s.cfg.TrustedProxyHops), s.now()); !ok {
			tooMany(w, wait, "Too many requests. Slow down a little.")
			return
		}
		session, ok := s.authenticate(r)
		if !ok || session.ID != r.PathValue("id") {
			writeProblem(w, http.StatusUnauthorized, "This capture session has ended or the token is wrong. Start a new session.")
			return
		}
		next(w, r, session)
	}
}

func (s *Server) deleteSession(w http.ResponseWriter, r *http.Request, session store.Session) {
	if err := s.store.DeleteSession(r.Context(), session.ID); err != nil {
		s.fail(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) listTraces(w http.ResponseWriter, r *http.Request, session store.Session) {
	traces, err := s.store.Traces(r.Context(), session.ID, 200)
	if err != nil {
		s.fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"traces":    traces,
		"spans":     session.SpanCount,
		"maxSpans":  s.cfg.MaxSpansPerSession,
		"expiresAt": session.ExpiresAt,
	})
}

var traceIDPattern = regexp.MustCompile(`^[0-9a-f]{32}$`)

func (s *Server) getTrace(w http.ResponseWriter, r *http.Request, session store.Session) {
	traceID := r.PathValue("trace")
	if !traceIDPattern.MatchString(traceID) {
		writeProblem(w, http.StatusBadRequest, "A trace id is 32 hex characters.")
		return
	}
	groups, err := s.store.Trace(r.Context(), session.ID, traceID)
	if errors.Is(err, store.ErrNotFound) {
		writeProblem(w, http.StatusNotFound, "This session has no spans for that trace.")
		return
	}
	if err != nil {
		s.fail(w, err)
		return
	}
	body, err := otlp.TracesData(groups)
	if err != nil {
		s.fail(w, err)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write(body)
}

// events streams Server-Sent Events: one "spans" event whenever the session
// receives spans, naming the traces they belong to. The page reads it with fetch,
// so the token travels in a header, never in a URL.
func (s *Server) events(w http.ResponseWriter, r *http.Request, session store.Session) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		writeProblem(w, http.StatusInternalServerError, "Streaming is not available.")
		return
	}
	if s.broker.Count(session.ID) >= s.cfg.StreamsPerSession {
		writeProblem(w, http.StatusTooManyRequests, "This session already has several pages listening. Close one.")
		return
	}
	updates, unsubscribe := s.broker.Subscribe(session.ID)
	defer unsubscribe()
	// The server's write timeout is for ordinary requests; a stream lives until
	// the page closes it or the session ends.
	_ = http.NewResponseController(w).SetWriteDeadline(time.Time{})

	h := w.Header()
	h.Set("Content-Type", "text/event-stream")
	h.Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)
	fmt.Fprint(w, ": connected\n\n")
	flusher.Flush()

	ctx := r.Context()
	heartbeat := time.NewTicker(20 * time.Second)
	defer heartbeat.Stop()
	end := time.NewTimer(time.Until(session.ExpiresAt))
	defer end.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-end.C:
			fmt.Fprint(w, "event: ended\ndata: {}\n\n")
			flusher.Flush()
			return
		case <-heartbeat.C:
			fmt.Fprint(w, ": still here\n\n")
		case ids := <-updates:
			data, _ := json.Marshal(map[string]any{"traceIds": ids})
			fmt.Fprintf(w, "event: spans\ndata: %s\n\n", data)
		}
		flusher.Flush()
	}
}

// OTLP/HTTP export

func (s *Server) export(w http.ResponseWriter, r *http.Request) {
	enc := otlp.Protobuf
	mediaType, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	switch mediaType {
	case "application/x-protobuf":
	case "application/json":
		enc = otlp.JSON
	default:
		w.Header().Set("Accept", "application/x-protobuf, application/json")
		writeProblem(w, http.StatusUnsupportedMediaType, "Send OTLP as application/x-protobuf or application/json.")
		return
	}
	reject := func(status int, message string) {
		body, contentType := otlp.ErrorBody(enc, 3, message)
		w.Header().Set("Content-Type", contentType)
		w.WriteHeader(status)
		_, _ = w.Write(body)
	}

	session, ok := s.authenticate(r)
	if !ok {
		reject(http.StatusUnauthorized, "Missing or unknown capture token. Set OTEL_EXPORTER_OTLP_TRACES_HEADERS=Authorization=Bearer <token>.")
		return
	}
	if ok, wait := s.exports.Allow(session.ID, s.now()); !ok {
		w.Header().Set("Retry-After", strconv.Itoa(int(wait.Seconds())+1))
		reject(http.StatusTooManyRequests, "Too many exports to this session; slow down.")
		return
	}
	if r.ContentLength > s.cfg.MaxBodyBytes {
		reject(http.StatusRequestEntityTooLarge, "Export batches are limited in size; send smaller batches.")
		return
	}
	body, err := otlp.ReadBody(http.MaxBytesReader(w, r.Body, s.cfg.MaxBodyBytes), r.Header.Get("Content-Encoding"), s.cfg.MaxInflatedBytes)
	var tooBig *http.MaxBytesError
	switch {
	case errors.As(err, &tooBig), errors.Is(err, otlp.ErrTooLarge):
		reject(http.StatusRequestEntityTooLarge, "Export batches are limited in size; send smaller batches.")
		return
	case errors.Is(err, otlp.ErrBadEncoding):
		reject(http.StatusUnsupportedMediaType, "Content-Encoding must be gzip or none.")
		return
	case err != nil:
		reject(http.StatusBadRequest, "Could not read the request body.")
		return
	}
	spans, err := otlp.Decode(body, enc)
	if err != nil {
		reject(http.StatusBadRequest, "This is not an OTLP trace export: "+err.Error())
		return
	}

	accepted := 0
	if len(spans) > 0 {
		accepted, err = s.store.AddSpans(r.Context(), session.ID, spans, s.cfg.MaxSpansPerSession)
		if err != nil && !errors.Is(err, store.ErrFull) {
			s.log.Error("store spans", "err", err)
			reject(http.StatusServiceUnavailable, "Could not store the spans; try again.")
			return
		}
	}
	if accepted > 0 {
		s.broker.Publish(session.ID, traceIDs(spans[:accepted]))
	}

	var resp []byte
	var contentType string
	if rejected := len(spans) - accepted; rejected > 0 {
		resp, contentType = otlp.PartialResponse(enc, int64(rejected),
			fmt.Sprintf("This capture session keeps up to %d spans; start a new session for more.", s.cfg.MaxSpansPerSession))
	} else {
		resp, contentType = otlp.Response(enc)
	}
	w.Header().Set("Content-Type", contentType)
	_, _ = w.Write(resp)
}

func traceIDs(spans []otlp.Span) []string {
	seen := map[string]bool{}
	var out []string
	for _, sp := range spans {
		if !seen[sp.TraceID] {
			seen[sp.TraceID] = true
			out = append(out, sp.TraceID)
		}
	}
	return out
}

// Helpers

func (s *Server) fail(w http.ResponseWriter, err error) {
	s.log.Error("request failed", "err", err)
	writeProblem(w, http.StatusInternalServerError, "Something went wrong on the server. Try again.")
}

func tooMany(w http.ResponseWriter, wait time.Duration, message string) {
	w.Header().Set("Retry-After", strconv.Itoa(int(wait.Seconds())+1))
	writeProblem(w, http.StatusTooManyRequests, message)
}

func writeProblem(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, map[string]string{"error": message})
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func random(n int) []byte {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		panic(err) // crypto/rand does not fail on supported platforms
	}
	return b
}
