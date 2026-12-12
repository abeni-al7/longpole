// Each service gets a small station tab colour, in order of first appearance.
// The colours mark which service a row belongs to and nothing else; red and amber
// are kept for the critical path and slack.

const TABS = ['#4f6d8f', '#6b8f71', '#8a6a9a', '#3f8f8b', '#a08c5b', '#6f7f8f', '#7d8450', '#9a6b6b']

export function serviceColours(services: string[]): Map<string, string> {
  const out = new Map<string, string>()
  for (const s of services) if (!out.has(s)) out.set(s, TABS[out.size % TABS.length]!)
  return out
}
