// Zipkin v2 JSON: a flat array of spans with microsecond timestamps.
// https://zipkin.io/zipkin-api/#/default/post_spans
//
// In Zipkin's original model a client and the server it calls report under the
// same span id (the server's copy is marked `shared`). Here the server half gets
// its own id, as a child of the client half, so every span has one parent.

import { asArray, asString, isObject, kindFrom, normaliseId, type RawSpan } from './raw.ts'
import type { AttrValue, SpanEvent } from '../model.ts'

export function looksLikeZipkin(doc: unknown): boolean {
  const first = asArray(doc)[0]
  return isObject(first) && 'traceId' in first && 'id' in first && 'timestamp' in first
}

export function readZipkin(doc: unknown): RawSpan[] {
  const spans: RawSpan[] = []
  const seen = new Set<string>()
  // Client halves first, so a shared server half always finds its parent id taken.
  const items = asArray(doc)
    .filter(isObject)
    .sort((a, b) => Number(a.shared === true) - Number(b.shared === true))
  for (const s of items) {
    const traceId = normaliseId(s.traceId)
    let id = normaliseId(s.id)
    let parentId = normaliseId(s.parentId)
    const start = typeof s.timestamp === 'number' ? s.timestamp : null
    if (!traceId || !id || start === null) continue
    const key = `${traceId}/${id}`
    if (seen.has(key)) {
      parentId = id
      id = `${id}-server`
    }
    seen.add(`${traceId}/${id}`)

    const local = isObject(s.localEndpoint) ? s.localEndpoint : {}
    const tags: Record<string, AttrValue> = {}
    if (isObject(s.tags)) for (const [k, v] of Object.entries(s.tags)) if (typeof v === 'string') tags[k] = v
    const length = typeof s.duration === 'number' ? s.duration : 0
    spans.push({
      traceId,
      id,
      parentId,
      service: asString(local.serviceName) || 'unknown service',
      name: asString(s.name) ?? '(unnamed)',
      kind: kindFrom(s.kind),
      start,
      end: start + length,
      error: 'error' in tags,
      statusMessage: typeof tags.error === 'string' && tags.error !== '' ? tags.error : null,
      attributes: tags,
      events: asArray(s.annotations).flatMap((a): SpanEvent[] =>
        isObject(a) && typeof a.timestamp === 'number' ? [{ time: a.timestamp, name: String(a.value ?? '') }] : [],
      ),
      detached: false,
    })
  }
  return spans
}
