// Turns a flat list of spans into the call tree every analysis walks.

import type { Span, Trace } from './model.ts'

export interface Node {
  span: Span
  parent: Node | null
  children: Node[]
  depth: number
  // True when the parent did not wait for this span: a FOLLOWS_FROM reference,
  // or a span that was still running when its parent finished (fire-and-forget
  // work, a message picked up from a queue).
  detached: boolean
  // The parent span id named a span that is not in the file.
  orphan: boolean
  // The span is drawn as reported, but analysed inside its parent's start and
  // end, because hosts' clocks disagree (see docs/adr/0003).
  skewed: boolean
}

export interface Tree {
  trace: Trace
  root: Node
  // Depth-first, children in start order: the order the waterfall draws.
  nodes: Node[]
  byId: Map<string, Node>
  // More than one span had no parent, so a synthetic span covers them all.
  syntheticRoot: boolean
}

export const SYNTHETIC_ID = '(trace)'

// Microseconds a child may run past its parent before it counts as not awaited.
const OVERRUN_TOLERANCE = 100

export function buildTree(trace: Trace): Tree {
  const byId = new Map<string, Node>()
  for (const span of trace.spans) {
    byId.set(span.id, { span, parent: null, children: [], depth: 0, detached: span.detached, orphan: false, skewed: false })
  }

  const tops: Node[] = []
  for (const node of byId.values()) {
    const parentId = node.span.parentId
    const parent = parentId ? byId.get(parentId) : undefined
    if (parent && parent !== node && !createsCycle(node, parent)) {
      node.parent = parent
      parent.children.push(node)
    } else {
      node.orphan = Boolean(parentId)
      tops.push(node)
    }
  }

  let root: Node
  let syntheticRoot = false
  if (tops.length === 1) {
    root = tops[0]!
  } else {
    syntheticRoot = true
    const start = tops.reduce((min, n) => Math.min(min, n.span.start), Infinity)
    const end = tops.reduce((max, n) => Math.max(max, n.span.end), -Infinity)
    root = {
      span: {
        id: SYNTHETIC_ID,
        parentId: null,
        service: '',
        name: 'Whole trace',
        kind: 'internal',
        start,
        end,
        error: false,
        statusMessage: null,
        attributes: {},
        events: [],
        detached: false,
      },
      parent: null,
      children: tops,
      depth: 0,
      detached: false,
      orphan: false,
      skewed: false,
    }
    for (const top of tops) top.parent = root
    byId.set(SYNTHETIC_ID, root)
  }

  const nodes: Node[] = []
  const stack: Node[] = [root]
  while (stack.length) {
    const node = stack.pop()!
    nodes.push(node)
    node.children.sort((a, b) => a.span.start - b.span.start || a.span.end - b.span.end)
    const parent = node.parent
    if (parent) {
      node.depth = parent.depth + 1
      const overrun = node.span.end - parent.span.end
      if (overrun > OVERRUN_TOLERANCE) {
        // A server span under the client call that reached it finishes writing its
        // response after the client has read it, so it often ends a little later.
        // That is still a call the client waited for; only a server that outlived
        // the call by more than half its own length was left behind (a timeout).
        const rpc = parent.span.kind === 'client' && node.span.kind === 'server'
        if (rpc && overrun <= 0.5 * (node.span.end - node.span.start)) node.skewed = true
        else node.detached = true
      }
      if (node.span.start < parent.span.start - OVERRUN_TOLERANCE) node.skewed = true
    }
    for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]!)
  }
  return { trace, root, nodes, byId, syntheticRoot }
}

function createsCycle(node: Node, parent: Node): boolean {
  // Only possible in a corrupt file: a parent chain that leads back to the node.
  const seen = new Set<Node>([node])
  for (let p: Node | null = parent; p; p = p.parent) {
    if (seen.has(p)) return true
    seen.add(p)
  }
  return false
}
