// A span as each reader first produces it: absolute times, before the trace is
// split by trace id and shifted to start at zero.

import type { AttrValue, SpanEvent, SpanKind } from '../model.ts'

export interface RawSpan {
  traceId: string
  id: string
  parentId: string | null
  service: string
  name: string
  kind: SpanKind
  // Microseconds since the Unix epoch. Fractions keep OTLP's nanoseconds.
  start: number
  end: number
  error: boolean
  statusMessage: string | null
  attributes: Record<string, AttrValue>
  events: SpanEvent[]
  detached: boolean
}

export const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

export const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

export const asString = (v: unknown): string | null =>
  typeof v === 'string' ? v : typeof v === 'number' ? String(v) : null

export function kindFrom(value: unknown): SpanKind {
  const v = String(value ?? '').toLowerCase()
  if (v === '2' || v.includes('server')) return 'server'
  if (v === '3' || v.includes('client')) return 'client'
  if (v === '4' || v.includes('producer')) return 'producer'
  if (v === '5' || v.includes('consumer')) return 'consumer'
  return 'internal'
}

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/

// OTLP JSON ids are hex, but protobuf-JSON encoders written before the spec
// settled emit base64. Everything is normalised to lowercase hex.
export function normaliseId(value: unknown): string | null {
  const s = asString(value)?.trim()
  if (!s) return null
  if (/^[0-9a-fA-F]+$/.test(s)) return /^0+$/.test(s) ? null : s.toLowerCase()
  if (BASE64.test(s) && (s.length === 12 || s.length === 24)) {
    const bytes = atob(s)
    let hex = ''
    for (let i = 0; i < bytes.length; i++) hex += bytes.charCodeAt(i).toString(16).padStart(2, '0')
    return /^0+$/.test(hex) ? null : hex
  }
  return s
}
