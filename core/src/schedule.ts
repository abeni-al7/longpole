// The replay model: what each span waited for, so the trace can be re-run with a
// span made faster and the critical path recomputed (docs/adr/0002).
//
// A trace records when things happened, not why. The model assumes:
//   - a child waits for its parent to start, then for every sibling that finished
//     before it started, then for its own gap (the parent's work in between);
//   - a parent finishes when the last child it waited for finishes, plus its own
//     work after that (its tail);
//   - detached children (see tree.ts) are placed by the same rule but never hold
//     their parent up.
// "Self time" is a span's own work: its gaps and its tail, or, for a span with no
// children it waited for, its whole duration.

import { TraceError } from './model.ts'
import type { Node, Tree } from './tree.ts'

const TOLERANCE = 1 // microseconds: exporters round, and back-to-back calls touch
const MAX_DEPTH = 5000

export interface Times {
  start: Float64Array
  end: Float64Array
}

interface Plan {
  // Immediate predecessors among the parent's waited children (node indexes).
  preds: number[][]
  // For a child with predecessors: time between the latest of them ending and the
  // child starting. Without predecessors: time from the parent's start.
  gap: Float64Array
  // Parent's own work after its last waited child, or its whole duration for a leaf.
  tail: Float64Array
  // Children each node waits for, and children it does not, in start order.
  waited: number[][]
  detached: number[][]
}

export interface Model {
  tree: Tree
  nodes: Node[]
  index: Map<Node, number>
  plan: Plan
  // Reported times, with children clamped inside their parent's start (clock skew).
  original: Times
}

export interface WhatIf {
  // Multiply a span's self time (0 makes it instant, 1 leaves it alone).
  scale?: ReadonlyMap<number, number>
  // Remove a span and everything under it: it takes no time and its gap goes too.
  remove?: ReadonlySet<number>
  // Groups of siblings to start together, as if called concurrently.
  together?: readonly (readonly number[])[]
  // Spans whose gap (the wait before them) is removed, such as a retry's backoff.
  noGap?: ReadonlySet<number>
  // Spans whose gap keeps its length when their parent's own work is scaled,
  // such as the pause before a retry, which is not work.
  keepGap?: ReadonlySet<number>
}

// Several what-ifs applied at once.
export function combine(...all: (WhatIf | null)[]): WhatIf {
  const scale = new Map<number, number>()
  const remove = new Set<number>()
  const noGap = new Set<number>()
  const keepGap = new Set<number>()
  const together: number[][] = []
  for (const w of all) {
    if (!w) continue
    w.scale?.forEach((k, i) => scale.set(i, Math.min(k, scale.get(i) ?? 1)))
    w.remove?.forEach((i) => remove.add(i))
    w.noGap?.forEach((i) => noGap.add(i))
    w.keepGap?.forEach((i) => keepGap.add(i))
    w.together?.forEach((g) => together.push([...g]))
  }
  return { scale, remove, noGap, keepGap, together }
}

export function buildModel(tree: Tree): Model {
  const nodes = tree.nodes
  const index = new Map<Node, number>()
  nodes.forEach((n, i) => index.set(n, i))
  const n = nodes.length
  const original: Times = { start: new Float64Array(n), end: new Float64Array(n) }
  for (let i = 0; i < n; i++) {
    const node = nodes[i]!
    if (node.depth > MAX_DEPTH) throw new TraceError(`Spans are nested more than ${MAX_DEPTH} deep.`)
    const parent = node.parent ? index.get(node.parent)! : -1
    const parentStart = parent >= 0 ? original.start[parent]! : -Infinity
    // A child the parent waited for is analysed inside the parent (clock skew).
    const parentEnd = parent >= 0 && !node.detached ? original.end[parent]! : Infinity
    original.start[i] = Math.min(Math.max(node.span.start, parentStart), parentEnd)
    original.end[i] = Math.max(Math.min(node.span.end, parentEnd), original.start[i]!)
  }

  const plan: Plan = {
    preds: nodes.map(() => []),
    gap: new Float64Array(n),
    tail: new Float64Array(n),
    waited: nodes.map(() => []),
    detached: nodes.map(() => []),
  }
  const { start, end } = original
  for (let p = 0; p < n; p++) {
    const kids = nodes[p]!.children.map((c) => index.get(c)!)
    const waited = kids.filter((c) => !nodes[c]!.detached)
    plan.waited[p] = waited
    plan.detached[p] = kids.filter((c) => nodes[c]!.detached)

    // Waited siblings by end time, with the latest start among each prefix, so a
    // child's immediate predecessors are found without comparing every pair.
    const byEnd = [...waited].sort((a, b) => end[a]! - end[b]!)
    const prefixMaxStart = new Float64Array(byEnd.length)
    let running = -Infinity
    byEnd.forEach((c, i) => {
      running = Math.max(running, start[c]!)
      prefixMaxStart[i] = running
    })

    for (const c of kids) {
      // Siblings that ended before c started: the prefix of byEnd.
      let lo = 0
      let hi = byEnd.length
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (end[byEnd[mid]!]! <= start[c]! + TOLERANCE) lo = mid + 1
        else hi = mid
      }
      const preds: number[] = []
      let latestEnd = -Infinity
      if (lo > 0) {
        // A predecessor that ended before another predecessor started is already
        // implied by it; keep only the ones that ended after the latest such start.
        const cutoff = prefixMaxStart[lo - 1]! + TOLERANCE
        for (let i = lo - 1; i >= 0; i--) {
          const q = byEnd[i]!
          if (q === c) continue
          if (end[q]! <= cutoff && preds.length) break
          preds.push(q)
          latestEnd = Math.max(latestEnd, end[q]!)
        }
      }
      plan.preds[c] = preds
      plan.gap[c] = preds.length ? Math.max(0, start[c]! - latestEnd) : start[c]! - start[p]!
    }

    const lastEnd = waited.reduce((max, c) => Math.max(max, end[c]!), -Infinity)
    plan.tail[p] = waited.length ? Math.max(0, end[p]! - lastEnd) : end[p]! - start[p]!
  }
  return { tree, nodes, index, plan, original }
}

// Re-runs the trace under a what-if and returns every span's new times.
export function replay(model: Model, whatIf: WhatIf = {}): Times {
  const n = model.nodes.length
  const times: Times = { start: new Float64Array(n), end: new Float64Array(n) }
  const { plan } = model
  const scale = whatIf.scale ?? new Map<number, number>()
  const remove = whatIf.remove ?? new Set<number>()
  const noGap = whatIf.noGap ?? new Set<number>()
  const keepGap = whatIf.keepGap ?? new Set<number>()
  // A grouped sibling borrows the first member's gap (and, in predsUnder, its predecessors).
  const leader = new Map<number, number>()
  for (const group of whatIf.together ?? []) for (const m of group.slice(1)) leader.set(m, group[0]!)
  const allPreds = predsUnder(model, whatIf)

  const run = (i: number, startAt: number, removed: boolean): void => {
    times.start[i] = startAt
    const k = removed ? 0 : (scale.get(i) ?? 1)
    const placeChild = (c: number) => {
      const from = leader.get(c) ?? c
      const preds = allPreds[c]!
      const goneToo = removed || remove.has(c)
      const gap = goneToo || noGap.has(c) ? 0 : plan.gap[from]! * (keepGap.has(c) ? 1 : k)
      const anchor = preds.length ? Math.max(...preds.map((q) => times.end[q]!)) : startAt
      run(c, anchor + gap, goneToo)
    }
    // Children in start order: a child's predecessors always start before it.
    let lastEnd = startAt
    for (const c of plan.waited[i]!) {
      placeChild(c)
      lastEnd = Math.max(lastEnd, times.end[c]!)
    }
    for (const c of plan.detached[i]!) placeChild(c)
    times.end[i] = (plan.waited[i]!.length ? lastEnd : startAt) + plan.tail[i]! * k
  }
  run(0, model.original.start[0]!, false)
  return times
}

// Self time: a span's own work, not spent waiting on a call it made.
export function selfTime(model: Model, i: number): number {
  const { plan } = model
  if (!plan.waited[i]!.length) return plan.tail[i]!
  let own = plan.tail[i]!
  for (const c of plan.waited[i]!) own += plan.gap[c]!
  return own
}

// Who each span waits for under a what-if. Grouped siblings start together, so a
// member waits for what the first member waited for, and anything that waited
// on one member (they used to run one after another) now waits on all of them.
export function predsUnder(model: Model, whatIf: WhatIf = {}): readonly (readonly number[])[] {
  const groups = whatIf.together ?? []
  if (!groups.length) return model.plan.preds
  const preds = model.plan.preds.map((p) => [...p])
  const groupOf = new Map<number, readonly number[]>()
  for (const g of groups) for (const m of g) groupOf.set(m, g)
  for (const g of groups) for (const m of g.slice(1)) preds[m] = [...model.plan.preds[g[0]!]!]
  for (let s = 0; s < preds.length; s++) {
    if (groupOf.has(s)) continue
    const out = new Set<number>()
    for (const q of preds[s]!) for (const m of groupOf.get(q) ?? [q]) out.add(m)
    preds[s] = [...out]
  }
  return preds
}

// How much later each span could have ended without delaying the request (the
// critical path method's total float). Gaps and tails are read from the times
// given, so this holds for a what-if replay too, where a gap may be removed or a
// parent's own work scaled.
export function slack(model: Model, times: Times, preds: readonly (readonly number[])[] = model.plan.preds): Float64Array {
  const n = model.nodes.length
  const latestEnd = new Float64Array(n).fill(Infinity)
  const { plan } = model
  latestEnd[0] = times.end[0]!
  // Parents come before children in model order, so one forward pass works.
  for (let p = 0; p < n; p++) {
    const waited = plan.waited[p]!
    if (!waited.length) continue
    let lastChildEnd = times.start[p]!
    for (const c of waited) lastChildEnd = Math.max(lastChildEnd, times.end[c]!)
    const deadline = latestEnd[p]! - Math.max(0, times.end[p]! - lastChildEnd)
    // Latest start each child may take: its own latest end minus its length.
    // Children are visited successors first; start times alone cannot order a
    // removed (zero-length) span and the one that followed it at the same instant.
    for (const c of waited) latestEnd[c] = deadline
    for (const c of successorsFirst(waited, preds)) {
      const latestStart = latestEnd[c]! - (times.end[c]! - times.start[c]!)
      let ready = times.start[p]!
      for (const q of preds[c]!) ready = Math.max(ready, times.end[q]!)
      const gap = Math.max(0, times.start[c]! - ready)
      for (const q of preds[c]!) latestEnd[q] = Math.min(latestEnd[q]!, latestStart - gap)
    }
  }
  const out = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    out[i] = model.nodes[i]!.detached || latestEnd[i] === Infinity ? 0 : Math.max(0, latestEnd[i]! - times.end[i]!)
  }
  return out
}

// Siblings ordered so that every span comes before the spans it waited for.
function successorsFirst(siblings: readonly number[], preds: readonly (readonly number[])[]): number[] {
  const out: number[] = []
  const seen = new Set<number>()
  const visit = (c: number) => {
    seen.add(c)
    for (const q of preds[c]!) if (!seen.has(q)) visit(q)
    out.push(c)
  }
  for (const c of siblings) if (!seen.has(c)) visit(c)
  return out.reverse()
}
