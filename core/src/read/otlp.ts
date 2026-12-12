// OTLP JSON: a TracesData object ({resourceSpans: [...]}) or the collector file
// exporter's JSON Lines, one TracesData per line.
// https://opentelemetry.io/docs/specs/otlp/#json-protobuf-encoding

import type { AttrValue, SpanEvent } from '../model.ts'
import { asArray, asString, isObject, kindFrom, normaliseId, type RawSpan } from './raw.ts'

export function looksLikeOtlp(doc: unknown): boolean {
  return isObject(doc) && Array.isArray(doc.resourceSpans)
}

export function readOtlp(docs: unknown[]): RawSpan[] {
  const spans: RawSpan[] = []
  for (const doc of docs) {
    if (!isObject(doc)) continue
    for (const rs of asArray(doc.resourceSpans)) {
      if (!isObject(rs)) continue
      const resource = attributes(isObject(rs.resource) ? rs.resource.attributes : undefined)
      const service = String(resource['service.name'] ?? 'unknown service')
      // instrumentationLibrarySpans is the pre-1.0 name for scopeSpans.
      const scopes = [...asArray(rs.scopeSpans), ...asArray(rs.instrumentationLibrarySpans)]
      for (const scope of scopes) {
        if (!isObject(scope)) continue
        for (const s of asArray(scope.spans)) {
          const span = readSpan(s, service)
          if (span) spans.push(span)
        }
      }
    }
  }
  return spans
}

function readSpan(s: unknown, service: string): RawSpan | null {
  if (!isObject(s)) return null
  const traceId = normaliseId(s.traceId)
  const id = normaliseId(s.spanId)
  const start = nanosToMicros(s.startTimeUnixNano)
  const end = nanosToMicros(s.endTimeUnixNano)
  if (!traceId || !id || start === null || end === null) return null
  const status = isObject(s.status) ? s.status : {}
  const kind = kindFrom(s.kind)
  return {
    traceId,
    id,
    parentId: normaliseId(s.parentSpanId),
    service,
    name: asString(s.name) ?? '(unnamed)',
    kind,
    start,
    end: Math.max(start, end),
    error: status.code === 2 || status.code === 'STATUS_CODE_ERROR',
    statusMessage: asString(status.message) || null,
    attributes: attributes(s.attributes),
    events: asArray(s.events).flatMap((e): SpanEvent[] => {
      if (!isObject(e)) return []
      const time = nanosToMicros(e.timeUnixNano)
      return time === null ? [] : [{ time, name: asString(e.name) ?? '' }]
    }),
    detached: false,
  }
}

// Nanosecond timestamps exceed 2^53, so they are split with BigInt before
// becoming microseconds.
export function nanosToMicros(value: unknown): number | null {
  const s = asString(value)
  if (!s || !/^\d+$/.test(s)) return null
  const ns = BigInt(s)
  return Number(ns / 1000n) + Number(ns % 1000n) / 1000
}

export function attributes(list: unknown): Record<string, AttrValue> {
  const out: Record<string, AttrValue> = {}
  for (const kv of asArray(list)) {
    if (!isObject(kv) || typeof kv.key !== 'string') continue
    const v = anyValue(kv.value)
    if (v !== null) out[kv.key] = v
  }
  return out
}

function anyValue(v: unknown): AttrValue | null {
  if (!isObject(v)) return null
  if (typeof v.stringValue === 'string') return v.stringValue
  if (typeof v.boolValue === 'boolean') return v.boolValue
  if (v.intValue !== undefined) return Number(v.intValue)
  if (v.doubleValue !== undefined) return Number(v.doubleValue)
  if (isObject(v.arrayValue)) {
    return asArray(v.arrayValue.values)
      .map(anyValue)
      .filter((x) => x !== null)
      .join(', ')
  }
  return null
}
