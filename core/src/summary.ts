// A Markdown summary for an issue or a pull request: the critical path and the
// findings, never the trace itself.

import type { Analysis } from './analyze.ts'
import { spanLabel } from './findings.ts'
import { ms, percent } from './format.ts'

export function summaryMarkdown(a: Analysis, title = rootTitle(a)): string {
  const lines: string[] = []
  lines.push(`### Longpole: ${title} took ${ms(a.total)}`, '')
  if (a.services.length) {
    lines.push(
      `Time on the critical path by service: ${a.services
        .slice(0, 6)
        .map((s) => `${s.service} ${ms(s.micros)} (${percent(s.micros, a.total)})`)
        .join(', ')}.`,
      '',
    )
  }
  if (a.levers.length) {
    lines.push('| Span on the critical path | Own time on the path | Most it can save |', '|---|---|---|')
    for (const l of a.levers.slice(0, 6)) {
      lines.push(`| \`${escape(spanLabel(a.model, l.node))}\` | ${ms(l.own)} | ${ms(l.ceiling)} |`)
    }
    lines.push('')
  }
  if (a.findings.length) {
    lines.push('**Findings**', '')
    a.findings.slice(0, 8).forEach((f, i) => {
      const saving = f.saving > 0 ? ` (about ${ms(f.saving)})` : ''
      lines.push(`${i + 1}. **${escape(f.title)}**${saving}. ${escape(f.detail)}`)
    })
  } else {
    lines.push('No findings: nothing on the critical path looks avoidable from the trace alone.')
  }
  lines.push('', '_Estimates replay the trace assuming each call waited only for the calls that finished before it started._')
  return lines.join('\n')
}

export function rootTitle(a: Analysis): string {
  return spanLabel(a.model, 0)
}

const escape = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ')
