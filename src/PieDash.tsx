import { formatMoney } from "./model"

export type PieSlice = { id: string; label: string; value: number; color: string }
export type PieStat = { label: string; value: string; tone?: "danger" }

function polar(cx: number, cy: number, r: number, angle: number): [number, number] {
  const rad = ((angle - 90) * Math.PI) / 180
  return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)]
}

function donutSlice(cx: number, cy: number, outer: number, inner: number, start: number, end: number): string {
  const sweep = Math.min(359.999, Math.max(0, end - start))
  if (sweep <= 0) return ""
  const finish = start + sweep
  const large = sweep > 180 ? 1 : 0
  const [ox1, oy1] = polar(cx, cy, outer, start)
  const [ox2, oy2] = polar(cx, cy, outer, finish)
  const [ix1, iy1] = polar(cx, cy, inner, finish)
  const [ix2, iy2] = polar(cx, cy, inner, start)
  return [
    `M ${ox1} ${oy1}`,
    `A ${outer} ${outer} 0 ${large} 1 ${ox2} ${oy2}`,
    `L ${ix1} ${iy1}`,
    `A ${inner} ${inner} 0 ${large} 0 ${ix2} ${iy2}`,
    "Z",
  ].join(" ")
}

export function PieDash({
  label,
  slices,
  stats,
}: {
  label: string
  slices: PieSlice[]
  stats: PieStat[]
}) {
  const total = slices.reduce((sum, slice) => sum + slice.value, 0)
  const cx = 40
  const cy = 40
  const outer = 34
  const inner = 20

  let angle = 0
  const paths = slices.map((slice) => {
    const sweep = total > 0 ? (slice.value / total) * 360 : 0
    const start = angle
    const end = angle + sweep
    angle = end
    return { ...slice, d: donutSlice(cx, cy, outer, inner, start, end) }
  })

  return (
    <section className="month-dash" aria-label={label}>
      <div className="month-pie" aria-hidden="true">
        <svg viewBox="0 0 80 80" width="80" height="80">
          {paths.length === 0 ? (
            <circle cx={cx} cy={cy} r={(outer + inner) / 2} fill="none" stroke="var(--line)" strokeWidth={outer - inner} />
          ) : (
            paths.map((slice) => (slice.d ? <path key={slice.id} d={slice.d} fill={slice.color} /> : null))
          )}
        </svg>
      </div>
      <div className="month-stats" style={{ gridTemplateColumns: `repeat(${Math.max(stats.length, 1)}, minmax(0, 1fr))` }}>
        {stats.map((stat) => (
          <div key={stat.label} className={stat.tone === "danger" ? "stat-danger" : undefined}>
            <span className="stat-label">{stat.label}</span>
            <strong>{stat.value}</strong>
          </div>
        ))}
      </div>
    </section>
  )
}

export function moneyStat(label: string, cents: number): PieStat {
  return { label, value: formatMoney(cents) }
}
