// Round time-axis marks: 0, 50 ms, 100 ms ... for a trace of any length.

const STEPS = [1, 2, 5]

export function ticks(totalMicros: number, target = 6): number[] {
  if (totalMicros <= 0) return [0]
  const rough = totalMicros / target
  const power = 10 ** Math.floor(Math.log10(rough))
  const step = STEPS.map((s) => s * power).find((s) => s >= rough) ?? 10 * power
  const out: number[] = []
  for (let t = 0; t <= totalMicros + 1e-9; t += step) out.push(t)
  return out
}
