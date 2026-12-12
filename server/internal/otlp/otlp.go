// Package otlp decodes OTLP/HTTP trace exports and turns stored spans back into
// OTLP JSON. https://opentelemetry.io/docs/specs/otlp/#otlphttp
//
// OTLP JSON is protobuf JSON with one deviation: trace and span ids are hex, not
// base64. Ids are converted on the way in and on the way out.
package otlp

import (
	"bytes"
	"compress/gzip"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"

	tracepb "go.opentelemetry.io/proto/otlp/trace/v1"
	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/encoding/protowire"
	"google.golang.org/protobuf/proto"
)

// Encoding of a request body, from its Content-Type.
type Encoding int

const (
	Protobuf Encoding = iota
	JSON
)

var (
	ErrTooLarge    = errors.New("request body too large")
	ErrBadEncoding = errors.New("unsupported content encoding")
)

// Span is one span flattened for storage, with the resource it came from.
type Span struct {
	TraceID  string
	SpanID   string
	ParentID string
	Name     string
	StartNs  uint64
	EndNs    uint64
	Service  string
	// OTLP JSON of the span and of its resource attributes.
	Body     []byte
	Resource []byte
}

// ReadBody reads a request body, inflating gzip, and refuses anything that grows
// past limit bytes (a small compressed body can inflate enormously).
func ReadBody(r io.Reader, contentEncoding string, limit int64) ([]byte, error) {
	switch contentEncoding {
	case "", "identity":
	case "gzip":
		zr, err := gzip.NewReader(io.LimitReader(r, limit+1))
		if err != nil {
			return nil, fmt.Errorf("gzip: %w", err)
		}
		defer zr.Close()
		r = zr
	default:
		return nil, ErrBadEncoding
	}
	body, err := io.ReadAll(io.LimitReader(r, limit+1))
	if err != nil {
		return nil, err
	}
	if int64(len(body)) > limit {
		return nil, ErrTooLarge
	}
	return body, nil
}

// Decode parses an export request and flattens its spans. ExportTraceServiceRequest
// and TracesData have the same fields and wire format, so the request is read as
// TracesData, which keeps the gRPC collector packages out of the build.
func Decode(body []byte, enc Encoding) ([]Span, error) {
	req := &tracepb.TracesData{}
	switch enc {
	case Protobuf:
		if err := proto.Unmarshal(body, req); err != nil {
			return nil, fmt.Errorf("protobuf: %w", err)
		}
	case JSON:
		converted, err := convertIDs(body, hexToBase64)
		if err != nil {
			return nil, err
		}
		if err := (protojson.UnmarshalOptions{DiscardUnknown: true}).Unmarshal(converted, req); err != nil {
			return nil, fmt.Errorf("json: %w", err)
		}
	}

	var out []Span
	for _, rs := range req.GetResourceSpans() {
		service := "unknown service"
		for _, kv := range rs.GetResource().GetAttributes() {
			if kv.GetKey() == "service.name" && kv.GetValue().GetStringValue() != "" {
				service = kv.GetValue().GetStringValue()
			}
		}
		resource, err := protojson.Marshal(rs.GetResource())
		if err != nil {
			return nil, err
		}
		for _, ss := range rs.GetScopeSpans() {
			for _, s := range ss.GetSpans() {
				if len(s.GetTraceId()) != 16 || len(s.GetSpanId()) != 8 {
					return nil, errors.New("every span needs a 16-byte trace id and an 8-byte span id")
				}
				body, err := MarshalSpan(s)
				if err != nil {
					return nil, err
				}
				out = append(out, Span{
					TraceID:  hex.EncodeToString(s.GetTraceId()),
					SpanID:   hex.EncodeToString(s.GetSpanId()),
					ParentID: hex.EncodeToString(s.GetParentSpanId()),
					Name:     s.GetName(),
					StartNs:  s.GetStartTimeUnixNano(),
					EndNs:    s.GetEndTimeUnixNano(),
					Service:  service,
					Body:     body,
					Resource: resource,
				})
			}
		}
	}
	return out, nil
}

// MarshalSpan writes a span as OTLP JSON (hex ids).
func MarshalSpan(s *tracepb.Span) ([]byte, error) {
	b, err := protojson.Marshal(s)
	if err != nil {
		return nil, err
	}
	return convertIDs(b, base64ToHex)
}

// Response encodes the success response, an ExportTraceServiceResponse with no
// partial_success, in the request's encoding: an empty message either way.
func Response(enc Encoding) ([]byte, string) {
	if enc == JSON {
		return []byte("{}"), "application/json"
	}
	return []byte{}, "application/x-protobuf"
}

// StoredResource pairs a resource's OTLP JSON with the spans recorded under it.
type StoredResource struct {
	Resource json.RawMessage
	Spans    []json.RawMessage
}

// TracesData builds an OTLP JSON TracesData document from stored spans.
func TracesData(groups []StoredResource) ([]byte, error) {
	type scopeSpans struct {
		Scope map[string]string `json:"scope"`
		Spans []json.RawMessage `json:"spans"`
	}
	type resourceSpans struct {
		Resource   json.RawMessage `json:"resource"`
		ScopeSpans []scopeSpans    `json:"scopeSpans"`
	}
	doc := struct {
		ResourceSpans []resourceSpans `json:"resourceSpans"`
	}{ResourceSpans: []resourceSpans{}}
	for _, g := range groups {
		doc.ResourceSpans = append(doc.ResourceSpans, resourceSpans{
			Resource:   g.Resource,
			ScopeSpans: []scopeSpans{{Scope: map[string]string{"name": "longpole capture"}, Spans: g.Spans}},
		})
	}
	return json.Marshal(doc)
}

var idKeys = map[string]bool{"traceId": true, "spanId": true, "parentSpanId": true}

// convertIDs rewrites every traceId, spanId and parentSpanId value in a JSON
// document (spans and their links) with fn.
func convertIDs(doc []byte, fn func(string) (string, error)) ([]byte, error) {
	dec := json.NewDecoder(bytes.NewReader(doc))
	dec.UseNumber()
	var v any
	if err := dec.Decode(&v); err != nil {
		return nil, fmt.Errorf("json: %w", err)
	}
	var walk func(any) error
	walk = func(node any) error {
		switch n := node.(type) {
		case map[string]any:
			for k, child := range n {
				if s, ok := child.(string); ok && idKeys[k] && s != "" {
					converted, err := fn(s)
					if err != nil {
						return fmt.Errorf("%s: %w", k, err)
					}
					n[k] = converted
					continue
				}
				if err := walk(child); err != nil {
					return err
				}
			}
		case []any:
			for _, child := range n {
				if err := walk(child); err != nil {
					return err
				}
			}
		}
		return nil
	}
	if err := walk(v); err != nil {
		return nil, err
	}
	return json.Marshal(v)
}

func hexToBase64(s string) (string, error) {
	b, err := hex.DecodeString(s)
	if err != nil {
		return "", errors.New("ids must be hex")
	}
	return base64.StdEncoding.EncodeToString(b), nil
}

func base64ToHex(s string) (string, error) {
	b, err := base64.StdEncoding.DecodeString(s)
	if err != nil {
		return "", err
	}
	return hex.EncodeToString(b), nil
}

// PartialResponse reports spans the server did not keep, as OTLP's
// ExportTracePartialSuccess. The protobuf form is written field by field to keep
// the gRPC collector packages out of the build.
func PartialResponse(enc Encoding, rejected int64, message string) ([]byte, string) {
	if enc == JSON {
		b, _ := json.Marshal(map[string]any{
			"partialSuccess": map[string]any{"rejectedSpans": fmt.Sprint(rejected), "errorMessage": message},
		})
		return b, "application/json"
	}
	var inner []byte
	inner = protowire.AppendTag(inner, 1, protowire.VarintType)
	inner = protowire.AppendVarint(inner, uint64(rejected))
	inner = protowire.AppendTag(inner, 2, protowire.BytesType)
	inner = protowire.AppendString(inner, message)
	var out []byte
	out = protowire.AppendTag(out, 1, protowire.BytesType)
	out = protowire.AppendBytes(out, inner)
	return out, "application/x-protobuf"
}

// ErrorBody is the google.rpc.Status OTLP/HTTP asks for with a failed request.
func ErrorBody(enc Encoding, code int32, message string) ([]byte, string) {
	if enc == JSON {
		b, _ := json.Marshal(map[string]any{"code": code, "message": message})
		return b, "application/json"
	}
	var out []byte
	out = protowire.AppendTag(out, 1, protowire.VarintType)
	out = protowire.AppendVarint(out, uint64(code))
	out = protowire.AppendTag(out, 2, protowire.BytesType)
	out = protowire.AppendString(out, message)
	return out, "application/x-protobuf"
}
