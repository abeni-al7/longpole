import { describe, expect, it } from 'vitest'
import { analyze, readTraces, runWhatIf, type Analysis } from '../src/index.ts'
import { otlp, type S } from './build.ts'

const run = (spans: S[]) => analyze(readTraces(otlp(spans)).traces[0]!)
const idx = (a: Analysis, name: string) => a.model.nodes.findIndex((n) => n.span.name === name)
const ms = (micros: number) => Math.round(micros / 1000)

describe('critical path', () => {
  // root 0-100: a 0-60 and b 0-30 in parallel, then c 60-90, then 10 ms of its own.
  const fan: S[] = [
    { id: 'root', start: 0, end: 100 },
    { id: 'a', parent: 'root', start: 0, end: 60 },
    { id: 'b', parent: 'root', start: 0, end: 30 },
    { id: 'c', parent: 'root', start: 60, end: 90 },
  ]

  it('follows the child that finished last and leaves the parallel one off', () => {
    const a = run(fan)
    expect(ms(a.total)).toBe(100)
    const names = a.path.segments.map((s) => a.model.nodes[s.node]!.span.name)
    expect(names).toEqual(['a', 'c', 'root'])
    expect(a.path.onPath.has(idx(a, 'b'))).toBe(false)
    expect(ms(a.path.own.get(idx(a, 'root'))!)).toBe(10)
  })

  it('gives the parallel call its slack', () => {
    const a = run(fan)
    expect(ms(a.slack[idx(a, 'b')]!)).toBe(30)
    expect(ms(a.slack[idx(a, 'a')]!)).toBe(0)
  })

  it('moves the long pole when the critical call gets faster', () => {
    const a = run(fan)
    // a made instant: c still waits for b (30 ms), so the gain is 30 ms, not 60.
    const r = runWhatIf(a, { scale: new Map([[idx(a, 'a'), 0]]) })
    expect(ms(r.total)).toBe(70)
    expect(r.path.onPath.has(idx(a, 'b'))).toBe(true)
    expect(r.joined).toContain(idx(a, 'b'))
    expect(a.levers.find((l) => l.node === idx(a, 'a'))!.ceiling).toBeCloseTo(30_000, -1)
  })

  it('does not let fire-and-forget work hold the request up', () => {
    const a = run([
      { id: 'root', start: 0, end: 50 },
      { id: 'work', parent: 'root', start: 0, end: 40 },
      { id: 'async', parent: 'root', start: 40, end: 300 },
    ])
    expect(ms(a.total)).toBe(50)
    expect(a.model.nodes[idx(a, 'async')]!.detached).toBe(true)
    expect(a.path.onPath.has(idx(a, 'async'))).toBe(false)
  })

  it('reads a child that starts before its parent (clock skew) inside the parent', () => {
    const a = run([
      { id: 'root', start: 10, end: 100 },
      { id: 'early', parent: 'root', start: 5, end: 60 },
    ])
    expect(a.model.nodes[idx(a, 'early')]!.skewed).toBe(true)
    expect(ms(a.total)).toBe(90)
  })

  it('covers several root spans with one synthetic span', () => {
    const a = run([
      { id: 'one', start: 0, end: 20 },
      { id: 'two', start: 30, end: 70 },
    ])
    expect(a.model.tree.syntheticRoot).toBe(true)
    expect(ms(a.total)).toBe(70)
  })
})

describe('findings', () => {
  it('finds calls that ran back to back and estimates starting them together', () => {
    const a = run([
      { id: 'checkout', service: 'store', start: 0, end: 100 },
      { id: 'pricing', service: 'pricing', parent: 'checkout', start: 0, end: 30 },
      { id: 'shipping', service: 'shipping', parent: 'checkout', start: 30, end: 70 },
      { id: 'tax', service: 'tax', parent: 'checkout', start: 70, end: 95 },
    ])
    const f = a.findings.find((x) => x.kind === 'sequential')!
    expect(f.title).toBe('3 calls ran one after another')
    // Together they take as long as the longest (40 ms) instead of 95.
    expect(ms(f.saving)).toBe(55)
  })

  it('finds an N+1 and normalises the literal values out of the query', () => {
    const spans: S[] = [{ id: 'cart', service: 'store', start: 0, end: 62 }]
    for (let i = 0; i < 6; i++) {
      spans.push({
        id: `q${i}`,
        service: 'store',
        name: 'SELECT items',
        parent: 'cart',
        start: 1 + i * 10,
        end: 10 + i * 10,
        query: `SELECT * FROM items WHERE id = ${i + 7}`,
      })
    }
    const a = run(spans)
    const f = a.findings.find((x) => x.kind === 'repeated')!
    expect(f.title).toBe('The same query ran 6 times in a row')
    expect(ms(f.saving)).toBe(50)
    expect(a.findings.some((x) => x.kind === 'sequential')).toBe(false)
  })

  it('finds retries and counts the failed attempts as wasted', () => {
    const a = run([
      { id: 'pay', service: 'store', start: 0, end: 90 },
      { id: 'try1', service: 'store', name: 'POST /charge', parent: 'pay', start: 0, end: 30, error: true },
      { id: 'try2', service: 'store', name: 'POST /charge', parent: 'pay', start: 40, end: 70, error: true },
      { id: 'try3', service: 'store', name: 'POST /charge', parent: 'pay', start: 75, end: 88 },
    ])
    const f = a.findings.find((x) => x.kind === 'retry')!
    expect(f.title).toBe('2 failed attempts before store POST /charge succeeded')
    // The 5 ms pause before the attempt that worked still happens.
    expect(ms(f.saving)).toBe(70)
    expect(a.findings.some((x) => x.kind === 'error')).toBe(false)
  })

  it('names own work on the critical path', () => {
    const a = run([
      { id: 'render', service: 'web', start: 0, end: 100 },
      { id: 'fetch', service: 'api', parent: 'render', start: 60, end: 80 },
    ])
    const f = a.findings.find((x) => x.kind === 'own-work')!
    expect(f.title).toBe('web render spent 80 ms on its own work')
    expect(f.detail).toContain('60 ms of it came before its first call')
  })

  it('stays quiet about a lean request', () => {
    const a = run([
      { id: 'root', start: 0, end: 20 },
      { id: 'db', parent: 'root', start: 0.2, end: 19.8 },
    ])
    expect(a.findings).toEqual([])
  })
})
