// The one shape every trace format is read into. Times are microseconds from the
// start of the earliest span in the trace, so they stay exact as plain numbers.

export type AttrValue = string | number | boolean
export type SpanKind = 'server' | 'client' | 'producer' | 'consumer' | 'internal'

export interface SpanEvent {
  time: number
  name: string
}

export interface Span {
  id: string
  parentId: string | null
  service: string
  name: string
  kind: SpanKind
  start: number
  end: number
  error: boolean
  statusMessage: string | null
  attributes: Record<string, AttrValue>
  events: SpanEvent[]
  // The parent did not wait for this span (a FOLLOWS_FROM reference, or a producer span).
  detached: boolean
}

export interface Trace {
  id: string
  format: TraceFormat
  // Wall-clock time of `start = 0`, in microseconds since the Unix epoch.
  epochMicros: number
  spans: Span[]
}

export type TraceFormat = 'otlp' | 'jaeger' | 'zipkin'

export class TraceError extends Error {
  override name = 'TraceError'
}

export const duration = (s: Pick<Span, 'start' | 'end'>) => s.end - s.start
