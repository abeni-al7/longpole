// Patterns a reviewer would point at, each with the time a fix would save,
// estimated by replaying the trace with the fix applied.

import type { CriticalPath } from './critical.ts'
import { list, ms, percent, plural } from './format.ts'
import type { Span } from './model.ts'
import { replay, selfTime, type Model, type WhatIf } from './schedule.ts'

export type FindingKind = 'sequential' | 'repeated' | 'retry' | 'own-work' | 'error'

export interface Finding {
  kind: FindingKind
  title: string
  detail: string
  // The spans the finding is about (node indexes); the first is the one to open.
  spans: number[]
  // The parent the spans sit under, when the finding is about a group of calls.
  parent: number | null
  // Estimated time saved end to end, in microseconds (0 when not estimable).
  saving: number
  // The change the estimate replayed, so the page can show it.
  whatIf: WhatIf | null
}

const REPEAT_MIN = 4
// Below this a finding is noise: whichever is larger.
const MIN_SAVING_MICROS = 1000
const MIN_SAVING_SHARE = 0.02

export function findFindings(model: Model, path: CriticalPath): Finding[] {
  const total = path.total
  const gain = (whatIf: WhatIf) => total - pathTotal(model, whatIf)
  const worthIt = (saving: number) => saving >= Math.max(MIN_SAVING_MICROS, total * MIN_SAVING_SHARE)
  const label = (i: number) => spanLabel(model, i)
  const findings: Finding[] = []
  const claimed = new Set<number>()
  const retries: WhatIf[] = []

  for (let p = 0; p < model.nodes.length; p++) {
    const waited = model.plan.waited[p]!
    if (waited.length < 2) continue

    // Retries: the same call repeated after it failed.
    for (const group of groupByShape(model, waited)) {
      const failed = group.filter((c) => model.nodes[c]!.span.error)
      if (group.length < 2 || !failed.length) continue
      const lastOk = !model.nodes[group.at(-1)!]!.span.error
      const wasted = lastOk ? failed : group.slice(0, -1)
      if (!wasted.length) continue
      // Without the failures there would be no pause before the next attempt either.
      const after = wasted.map((c) => group[group.indexOf(c) + 1]).filter((c) => c !== undefined)
      const whatIf: WhatIf = { remove: new Set(wasted), noGap: new Set(after) }
      retries.push(whatIf)
      const saving = gain(whatIf)
      wasted.forEach((c) => claimSubtree(model, c, claimed))
      findings.push({
        kind: 'retry',
        title: lastOk
          ? `${plural(wasted.length, 'failed attempt')} before ${label(group.at(-1)!)} succeeded`
          : `${label(group[0]!)} failed ${plural(group.length, 'time')}`,
        detail: lastOk
          ? `${label(p)} called ${label(group[0]!)} ${group.length} times; the first ${wasted.length === 1 ? 'one' : wasted.length} failed. Without the failed attempts and the pauses before each retry the request would have taken ${ms(saving)} less (${percent(saving, total)}).`
          : `${label(p)} called ${label(group[0]!)} ${group.length} times and every attempt failed.`,
        spans: group,
        parent: p,
        saving,
        whatIf,
      })
    }

    // N+1: the same query or call made many times, one after another.
    for (const group of groupByShape(model, waited)) {
      if (group.length < REPEAT_MIN || group.some((c) => claimed.has(c))) continue
      const inSequence = group.filter((c) => model.plan.preds[c]!.some((q) => group.includes(q))).length
      if (inSequence < (group.length - 1) * 0.75) continue
      const whatIf: WhatIf = { remove: new Set(group.slice(1)) }
      const saving = gain(whatIf)
      if (!worthIt(saving)) continue
      group.forEach((c) => claimed.add(c))
      const statement = queryText(model, group[0]!)
      findings.push({
        kind: 'repeated',
        title: `The same ${statement ? 'query' : 'call'} ran ${group.length} times in a row`,
        detail: `${label(p)} made ${group.length} calls to ${label(group[0]!)}, each waiting for the one before. One batched ${statement ? 'query' : 'call'} that costs about as much as one of them would save ${ms(saving)} (${percent(saving, total)}).`,
        spans: group,
        parent: p,
        saving,
        whatIf,
      })
    }

    // Calls to different places made one after another, which might run together.
    for (const chain of sequentialChains(model, waited, claimed)) {
      if (!chain.some((c) => path.onPath.has(c))) continue
      const whatIf: WhatIf = { together: [chain] }
      const saving = gain(whatIf)
      if (!worthIt(saving)) continue
      chain.forEach((c) => claimed.add(c))
      findings.push({
        kind: 'sequential',
        title: `${plural(chain.length, 'call')} ran one after another`,
        detail: `${label(p)} called ${list(chain.map(label))} back to back. If none of them needs another's result, starting them together would save ${ms(saving)} (${percent(saving, total)}).`,
        spans: chain,
        parent: p,
        saving,
        whatIf,
      })
    }
  }

  // Own work on the critical path: time a span spent that was not a call it made.
  // The pause before a retry is not work, so it keeps its length here; the retry
  // finding above accounts for it.
  const pauses = new Set<number>()
  for (const r of retries) r.noGap?.forEach((c) => pauses.add(c))
  for (const i of path.own.keys()) {
    if (!model.plan.waited[i]!.length || (i === 0 && model.tree.syntheticRoot)) continue
    const whatIf: WhatIf = { scale: new Map([[i, 0]]), keepGap: pauses }
    const saving = gain(whatIf)
    if (!worthIt(saving) || saving < total * 0.05) continue
    const firstCall = model.plan.waited[i]![0]!
    const before = model.plan.preds[firstCall]!.length ? 0 : model.plan.gap[firstCall]!
    findings.push({
      kind: 'own-work',
      title: `${label(i)} spent ${ms(saving)} on its own work`,
      detail: `${ms(saving)} of the request (${percent(saving, total)}) was ${label(i)} working, not waiting on a call it made${pauses.size ? ' (not counting the pauses before retries)' : ''}${before >= saving * 0.5 ? `; ${ms(before)} of it came before its first call, which often means waiting for a connection, a lock or a queue` : ''}. All of its own time is ${ms(selfTime(model, i))}.`,
      spans: [i],
      parent: null,
      saving,
      whatIf,
    })
  }

  // Errors the request waited on.
  for (const i of path.onPath) {
    const span = model.nodes[i]!.span
    if (!span.error || claimed.has(i)) continue
    // A failing call is reported once, at the outermost span that failed.
    const parent = model.nodes[i]!.parent
    if (parent?.span.error && path.onPath.has(model.index.get(parent)!)) continue
    findings.push({
      kind: 'error',
      title: `${label(i)} failed`,
      detail: `${label(i)} returned an error${span.statusMessage ? ` ("${span.statusMessage}")` : ''} and the request waited for it.`,
      spans: [i],
      parent: null,
      saving: 0,
      whatIf: null,
    })
  }

  const order: Record<FindingKind, number> = { error: 0, retry: 1, repeated: 2, sequential: 3, 'own-work': 4 }
  return findings.sort((a, b) => b.saving - a.saving || order[a.kind] - order[b.kind])
}

export function pathTotal(model: Model, whatIf: WhatIf): number {
  const times = replay(model, whatIf)
  return times.end[0]! - times.start[0]!
}

// "service name", the way findings refer to a span.
export function spanLabel(model: Model, i: number): string {
  const span = model.nodes[i]!.span
  const name = displayName(span)
  return span.service ? `${span.service} ${name}` : name
}

const METHODS = /^(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)$/i
const URL_KEYS = ['url.full', 'http.url', 'http.target', 'url.path'] as const

// Older HTTP client instrumentation names a span only by its method ("GET"); the
// path from its URL says which call it was.
export function displayName(span: Span): string {
  if (!METHODS.test(span.name)) return span.name
  for (const key of URL_KEYS) {
    const value = span.attributes[key]
    if (typeof value !== 'string') continue
    const path = value.startsWith('/') ? value : safePath(value)
    if (path) return `${span.name.toUpperCase()} ${path.split('?')[0]}`
  }
  return span.name
}

function safePath(url: string): string | null {
  try {
    return new URL(url).pathname
  } catch {
    return null
  }
}

function claimSubtree(model: Model, i: number, claimed: Set<number>): void {
  const stack = [model.nodes[i]!]
  while (stack.length) {
    const node = stack.pop()!
    claimed.add(model.index.get(node)!)
    stack.push(...node.children)
  }
}

const QUERY_KEYS = ['db.query.text', 'db.statement'] as const

function queryText(model: Model, i: number): string | null {
  const attrs = model.nodes[i]!.span.attributes
  for (const key of QUERY_KEYS) if (typeof attrs[key] === 'string') return attrs[key]
  return null
}

// Calls of the same shape: same service and name, and the same query once its
// literal values are taken out (WHERE id = 7 and WHERE id = 9 are one shape).
function groupByShape(model: Model, children: number[]): number[][] {
  const groups = new Map<string, number[]>()
  for (const c of children) {
    const span = model.nodes[c]!.span
    const query = queryText(model, c)
    const key = `${span.service}\u0000${displayName(span)}\u0000${query ? normaliseQuery(query) : ''}`
    const group = groups.get(key)
    if (group) group.push(c)
    else groups.set(key, [c])
  }
  return [...groups.values()]
}

export function normaliseQuery(sql: string): string {
  return sql
    .replace(/'(?:[^']|'')*'/g, '?')
    .replace(/\b\d+(?:\.\d+)?\b/g, '?')
    .replace(/\(\s*\?(?:\s*,\s*\?)*\s*\)/g, '(?)')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

// Runs of waited siblings where each one started only after the previous ended
// and waited for nothing else, with at least two different targets in the run.
// Spans another finding already explains break a run rather than join it.
function sequentialChains(model: Model, waited: number[], claimed: ReadonlySet<number>): number[][] {
  const chains: number[][] = []
  let run: number[] = []
  const flush = () => {
    const shapes = new Set(run.map((c) => `${model.nodes[c]!.span.service}\u0000${displayName(model.nodes[c]!.span)}`))
    if (run.length >= 2 && shapes.size >= 2) chains.push(run)
    run = []
  }
  for (const c of waited) {
    if (claimed.has(c)) {
      flush()
      continue
    }
    const preds = model.plan.preds[c]!
    const prev = run.at(-1)
    if (prev !== undefined && preds.length === 1 && preds[0] === prev) run.push(c)
    else {
      flush()
      run = [c]
    }
  }
  flush()
  return chains
}
