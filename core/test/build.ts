// Builds small OTLP JSON traces from a compact description, in milliseconds.

export interface S {
  id: string
  parent?: string
  service?: string
  name?: string
  start: number
  end: number
  error?: boolean
  query?: string
}

export function otlp(spans: S[], traceId = 'aa'.repeat(16)): string {
  const byService = new Map<string, S[]>()
  for (const s of spans) {
    const svc = s.service ?? 'app'
    byService.set(svc, [...(byService.get(svc) ?? []), s])
  }
  const base = 1_700_000_000_000_000_000n
  const ns = (msValue: number) => String(base + BigInt(Math.round(msValue * 1_000_000)))
  const hex = (id: string) => Buffer.from(id).toString('hex').padStart(16, '0').slice(-16)
  return JSON.stringify({
    resourceSpans: [...byService].map(([service, list]) => ({
      resource: { attributes: [{ key: 'service.name', value: { stringValue: service } }] },
      scopeSpans: [
        {
          scope: { name: 'test' },
          spans: list.map((s) => ({
            traceId,
            spanId: hex(s.id),
            parentSpanId: s.parent ? hex(s.parent) : '',
            name: s.name ?? s.id,
            kind: 3,
            startTimeUnixNano: ns(s.start),
            endTimeUnixNano: ns(s.end),
            attributes: s.query ? [{ key: 'db.query.text', value: { stringValue: s.query } }] : [],
            status: s.error ? { code: 2, message: 'boom' } : {},
          })),
        },
      ],
    })),
  })
}
