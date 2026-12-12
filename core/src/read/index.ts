// Detects the format of a pasted or dropped trace file and reads it into traces.

import { TraceError, type Span, type Trace, type TraceFormat } from '../model.ts'
import { looksLikeJaeger, readJaeger } from './jaeger.ts'
import { looksLikeOtlp, readOtlp } from './otlp.ts'
import type { RawSpan } from './raw.ts'
import { looksLikeZipkin, readZipkin } from './zipkin.ts'

export const MAX_TEXT_BYTES = 64 * 1024 * 1024
export const MAX_SPANS = 50_000

export interface ReadResult {
  format: TraceFormat
  // Every trace in the file, the one with the most spans first.
  traces: Trace[]
}

export function readTraces(text: string): ReadResult {
  if (text.length > MAX_TEXT_BYTES) throw new TraceError('This file is larger than 64 MB.')
  const docs = parseDocuments(text)
  let format: TraceFormat
  let raw: RawSpan[]
  if (docs.length && docs.every(looksLikeOtlp)) {
    format = 'otlp'
    raw = readOtlp(docs)
  } else if (docs.length === 1 && looksLikeJaeger(docs[0])) {
    format = 'jaeger'
    raw = readJaeger(docs[0])
  } else if (docs.length === 1 && looksLikeZipkin(docs[0])) {
    format = 'zipkin'
    raw = readZipkin(docs[0])
  } else {
    throw new TraceError(
      'This is not a trace Longpole can read. It reads OTLP JSON, Jaeger JSON (the "Download JSON" file) and Zipkin v2 JSON.',
    )
  }
  if (!raw.length) throw new TraceError('The file is a trace export, but it holds no spans.')
  if (raw.length > MAX_SPANS) throw new TraceError(`This file holds ${raw.length} spans; Longpole reads up to ${MAX_SPANS}.`)
  return { format, traces: group(raw, format) }
}

// A whole JSON document, or JSON Lines (the collector's file exporter writes one
// TracesData object per line).
function parseDocuments(text: string): unknown[] {
  const trimmed = text.trim()
  if (!trimmed) throw new TraceError('The file is empty.')
  try {
    return [JSON.parse(trimmed)]
  } catch {
    const docs: unknown[] = []
    for (const [i, line] of trimmed.split(/\r?\n/).entries()) {
      if (!line.trim()) continue
      try {
        docs.push(JSON.parse(line))
      } catch {
        throw new TraceError(`This is not valid JSON (line ${i + 1}).`)
      }
    }
    return docs
  }
}

function group(raw: RawSpan[], format: TraceFormat): Trace[] {
  const byTrace = new Map<string, RawSpan[]>()
  for (const s of raw) {
    const list = byTrace.get(s.traceId)
    if (list) list.push(s)
    else byTrace.set(s.traceId, [s])
  }
  const traces: Trace[] = []
  for (const [id, list] of byTrace) {
    const epoch = list.reduce((min, s) => Math.min(min, s.start), Infinity)
    const seen = new Set<string>()
    const spans: Span[] = []
    for (const s of list) {
      // Exporters retry, so the same span can arrive twice.
      if (seen.has(s.id)) continue
      seen.add(s.id)
      spans.push({
        id: s.id,
        parentId: s.parentId,
        service: s.service,
        name: s.name,
        kind: s.kind,
        start: s.start - epoch,
        end: s.end - epoch,
        error: s.error,
        statusMessage: s.statusMessage,
        attributes: s.attributes,
        events: s.events.map((e) => ({ time: e.time - epoch, name: e.name })),
        detached: s.detached,
      })
    }
    traces.push({ id, format, epochMicros: epoch, spans })
  }
  return traces.sort((a, b) => b.spans.length - a.spans.length)
}
