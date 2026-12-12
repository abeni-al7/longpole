// One call from a parsed trace to everything the page shows.

import { criticalPath, type CriticalPath } from './critical.ts'
import { findFindings, spanLabel, type Finding } from './findings.ts'
import type { Trace } from './model.ts'
import { buildModel, predsUnder, replay, selfTime, slack, type Model, type Times, type WhatIf } from './schedule.ts'
import { buildTree } from './tree.ts'

export interface Lever {
  node: number
  // Time this span spends on its own on the critical path.
  own: number
  // End-to-end gain if its own work took no time: the most fixing it can save.
  ceiling: number
}

export interface ServiceShare {
  service: string
  micros: number
}

export interface Analysis {
  model: Model
  times: Times
  path: CriticalPath
  slack: Float64Array
  findings: Finding[]
  // Spans on the critical path, the ones that would save the most first.
  levers: Lever[]
  // Critical path time by service, largest first.
  services: ServiceShare[]
  total: number
}

const MAX_LEVERS = 12
// Replaying is linear in the trace's size; cap the candidates on huge traces.
const MAX_LEVER_CANDIDATES = 200

export function analyze(trace: Trace): Analysis {
  const model = buildModel(buildTree(trace))
  const times = model.original
  const path = criticalPath(model, times)
  const total = path.total
  const candidates = [...path.own]
    .filter(([i]) => !(i === 0 && model.tree.syntheticRoot))
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_LEVER_CANDIDATES)
  const levers = candidates
    .map(([node, own]) => {
      const t = replay(model, { scale: new Map([[node, 0]]) })
      return { node, own, ceiling: total - (t.end[0]! - t.start[0]!) }
    })
    .sort((a, b) => b.ceiling - a.ceiling || b.own - a.own)
    .slice(0, MAX_LEVERS)
  return {
    model,
    times,
    path,
    slack: slack(model, times),
    findings: findFindings(model, path),
    levers,
    services: servicesOn(model, path),
    total,
  }
}

export interface WhatIfResult {
  times: Times
  path: CriticalPath
  slack: Float64Array
  total: number
  // Spans on the new critical path that were not on the original one.
  joined: number[]
}

export function runWhatIf(analysis: Analysis, whatIf: WhatIf): WhatIfResult {
  const times = replay(analysis.model, whatIf)
  const path = criticalPath(analysis.model, times)
  const joined = [...path.own.keys()].filter((i) => !analysis.path.own.has(i))
  return { times, path, slack: slack(analysis.model, times, predsUnder(analysis.model, whatIf)), total: path.total, joined }
}

export function servicesOn(model: Model, path: CriticalPath): ServiceShare[] {
  const by = new Map<string, number>()
  for (const [i, own] of path.own) {
    const service = model.nodes[i]!.span.service || 'unattributed'
    by.set(service, (by.get(service) ?? 0) + own)
  }
  return [...by].map(([service, micros]) => ({ service, micros })).sort((a, b) => b.micros - a.micros)
}

export { selfTime, spanLabel }
