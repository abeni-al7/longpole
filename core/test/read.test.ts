import { describe, expect, it } from 'vitest'
import { readTraces, TraceError } from '../src/index.ts'
import { otlp } from './build.ts'

describe('reading', () => {
  it('reads OTLP JSON and shifts times to start at zero', () => {
    const { format, traces } = readTraces(otlp([{ id: 'r', start: 5, end: 9 }, { id: 'c', parent: 'r', start: 6, end: 8 }]))
    expect(format).toBe('otlp')
    const [root, child] = traces[0]!.spans
    expect(root!.start).toBe(0)
    expect(root!.end).toBe(4000)
    expect(child!.parentId).toBe(root!.id)
  })

  it('reads the collector file exporter (JSON Lines) and splits traces by id', () => {
    const text = [otlp([{ id: 'a', start: 0, end: 1 }], '11'.repeat(16)), otlp([{ id: 'b', start: 0, end: 1 }, { id: 'c', parent: 'b', start: 0, end: 1 }], '22'.repeat(16))].join('\n')
    const { traces } = readTraces(text)
    expect(traces.map((t) => t.spans.length)).toEqual([2, 1])
  })

  it('accepts base64 ids from older protobuf-JSON encoders', () => {
    const doc = JSON.parse(otlp([{ id: 'r', start: 0, end: 1 }]))
    const span = doc.resourceSpans[0].scopeSpans[0].spans[0]
    span.traceId = Buffer.from('aa'.repeat(16), 'hex').toString('base64')
    span.spanId = Buffer.from(span.spanId, 'hex').toString('base64')
    expect(readTraces(JSON.stringify(doc)).traces[0]!.id).toBe('aa'.repeat(16))
  })

  it('reads Jaeger JSON with FOLLOWS_FROM marked as detached', () => {
    const doc = {
      data: [
        {
          traceID: 'abc123',
          processes: { p1: { serviceName: 'frontend' }, p2: { serviceName: 'driver' } },
          spans: [
            { traceID: 'abc123', spanID: '01', operationName: 'HTTP GET /dispatch', references: [], startTime: 1000, duration: 5000, processID: 'p1', tags: [{ key: 'span.kind', type: 'string', value: 'server' }] },
            { traceID: 'abc123', spanID: '02', operationName: 'FindNearest', references: [{ refType: 'CHILD_OF', traceID: 'abc123', spanID: '01' }], startTime: 1500, duration: 3000, processID: 'p2', tags: [{ key: 'error', type: 'bool', value: true }] },
            { traceID: 'abc123', spanID: '03', operationName: 'publish', references: [{ refType: 'FOLLOWS_FROM', traceID: 'abc123', spanID: '01' }], startTime: 2000, duration: 100, processID: 'p1', tags: [] },
          ],
        },
      ],
    }
    const { format, traces } = readTraces(JSON.stringify(doc))
    expect(format).toBe('jaeger')
    const spans = traces[0]!.spans
    expect(spans[1]).toMatchObject({ service: 'driver', error: true, start: 500, end: 3500 })
    expect(spans[2]!.detached).toBe(true)
  })

  it('reads Zipkin v2 and splits a shared client/server span in two', () => {
    const doc = [
      { traceId: 't1', id: 'a', name: 'get /', timestamp: 100, duration: 50, kind: 'SERVER', localEndpoint: { serviceName: 'web' } },
      { traceId: 't1', id: 'b', parentId: 'a', name: 'get /user', timestamp: 110, duration: 30, kind: 'CLIENT', localEndpoint: { serviceName: 'web' } },
      { traceId: 't1', id: 'b', parentId: 'a', name: 'get /user', timestamp: 112, duration: 25, kind: 'SERVER', shared: true, localEndpoint: { serviceName: 'users' } },
    ]
    const { format, traces } = readTraces(JSON.stringify(doc))
    expect(format).toBe('zipkin')
    const server = traces[0]!.spans.find((s) => s.service === 'users')!
    expect(server.parentId).toBe('b')
    expect(server.id).toBe('b-server')
  })

  it('explains what it can read when it cannot read the file', () => {
    expect(() => readTraces('{"hello": 1}')).toThrow(TraceError)
    expect(() => readTraces('not json')).toThrow(/not valid JSON/)
    expect(() => readTraces('')).toThrow(/empty/)
  })
})
