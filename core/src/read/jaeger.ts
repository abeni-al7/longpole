// Jaeger's JSON, as the UI's "Download JSON" and the /api/traces endpoint give it:
// {data: [{traceID, spans: [...], processes: {p1: {serviceName}}}]}.
// Times are microseconds; the parent is a CHILD_OF or FOLLOWS_FROM reference.

import type { AttrValue, SpanEvent } from '../model.ts'
import { asArray, asString, isObject, kindFrom, normaliseId, type RawSpan } from './raw.ts'

export function looksLikeJaeger(doc: unknown): boolean {
  if (!isObject(doc)) return false
  const first = asArray(doc.data)[0]
  return isObject(first) && Array.isArray(first.spans)
}

export function readJaeger(doc: unknown): RawSpan[] {
  if (!isObject(doc)) return []
  const out: RawSpan[] = []
  for (const trace of asArray(doc.data)) {
    if (!isObject(trace)) continue
    const processes = isObject(trace.processes) ? trace.processes : {}
    for (const s of asArray(trace.spans)) {
      const span = readSpan(s, processes)
      if (span) out.push(span)
    }
  }
  return out
}

function readSpan(s: unknown, processes: Record<string, unknown>): RawSpan | null {
  if (!isObject(s)) return null
  const traceId = normaliseId(s.traceID)
  const id = normaliseId(s.spanID)
  const start = typeof s.startTime === 'number' ? s.startTime : null
  const length = typeof s.duration === 'number' ? s.duration : null
  if (!traceId || !id || start === null || length === null) return null

  const refs = asArray(s.references).filter(isObject)
  const parentRef = refs.find((r) => r.refType === 'CHILD_OF') ?? refs.find((r) => r.refType === 'FOLLOWS_FROM')
  const process = processes[String(s.processID)]
  const tags = tagMap(s.tags)
  const errorTag = tags.error === true || tags.error === 'true'
  const statusError = tags['otel.status_code'] === 'ERROR'
  return {
    traceId,
    id,
    parentId: parentRef ? normaliseId(parentRef.spanID) : null,
    service: (isObject(process) && asString(process.serviceName)) || 'unknown service',
    name: asString(s.operationName) ?? '(unnamed)',
    kind: kindFrom(tags['span.kind']),
    start,
    end: start + Math.max(0, length),
    error: errorTag || statusError,
    statusMessage: asString(tags['otel.status_description']) || null,
    attributes: tags,
    events: asArray(s.logs).flatMap((log): SpanEvent[] => {
      if (!isObject(log) || typeof log.timestamp !== 'number') return []
      const fields = tagMap(log.fields)
      return [{ time: log.timestamp, name: String(fields.event ?? fields.message ?? 'log') }]
    }),
    detached: parentRef?.refType === 'FOLLOWS_FROM',
  }
}

function tagMap(list: unknown): Record<string, AttrValue> {
  const out: Record<string, AttrValue> = {}
  for (const t of asArray(list)) {
    if (!isObject(t) || typeof t.key !== 'string') continue
    const v = t.value
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') out[t.key] = v
  }
  return out
}
