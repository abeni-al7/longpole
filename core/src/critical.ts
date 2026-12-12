// The critical path: the chain of work that decided when the request finished.
//
// Walking back from the root's end, a span's time is either spent waiting on the
// child that finished last before that moment, or spent on its own work. This is
// the algorithm Jaeger and Uber's CRISP use, run here on any schedule, so a what-if
// replay gets its own critical path.

import type { Model, Times } from './schedule.ts'

export interface Segment {
  node: number
  start: number
  end: number
}

export interface CriticalPath {
  // Time-ordered pieces of the path. Each is time a span spent on its own work.
  segments: Segment[]
  // Total time each span contributed to the path (node index -> microseconds).
  own: Map<number, number>
  // Every span the path passes through, including ones that only waited.
  onPath: Set<number>
  total: number
}

export function criticalPath(model: Model, times: Times): CriticalPath {
  const segments: Segment[] = []
  const onPath = new Set<number>()
  const { plan } = model

  // Iterative, so deep traces cannot exhaust the stack: each frame is a span and
  // the moment its walk has reached, plus its children ordered by end time.
  interface Frame {
    node: number
    cursor: number
    byEndDesc: number[]
    next: number
  }
  const open = (node: number, until: number): Frame => {
    onPath.add(node)
    const byEndDesc = [...plan.waited[node]!].sort((a, b) => times.end[b]! - times.end[a]!)
    return { node, cursor: Math.min(until, times.end[node]!), byEndDesc, next: 0 }
  }

  const stack: Frame[] = [open(0, times.end[0]!)]
  while (stack.length) {
    const f = stack[stack.length - 1]!
    const nodeStart = times.start[f.node]!
    // The child that finished last before the cursor. The cursor only moves back,
    // so children skipped once can never qualify later: one pass per span.
    let pick = -1
    while (f.next < f.byEndDesc.length) {
      const c = f.byEndDesc[f.next++]!
      if (times.start[c]! < f.cursor && times.end[c]! > nodeStart) {
        pick = c
        break
      }
    }
    if (pick === -1) {
      if (f.cursor > nodeStart) segments.push({ node: f.node, start: nodeStart, end: f.cursor })
      stack.pop()
      continue
    }
    const childEnd = Math.min(times.end[pick]!, f.cursor)
    if (f.cursor > childEnd) segments.push({ node: f.node, start: childEnd, end: f.cursor })
    f.cursor = Math.max(times.start[pick]!, nodeStart)
    stack.push(open(pick, childEnd))
  }

  segments.sort((a, b) => a.start - b.start)
  const own = new Map<number, number>()
  for (const s of segments) own.set(s.node, (own.get(s.node) ?? 0) + (s.end - s.start))
  return { segments, own, onPath, total: times.end[0]! - times.start[0]! }
}
