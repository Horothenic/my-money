import { ChevronIcon, PeopleIcon } from "./Icons"
import { MiniPie, type PieSlice } from "./PieDash"
import { formatMoney, spentByCategory, type Category, type Entry } from "./model"

const LEFT_COLOR = "#373E47"

function buildSlices(categories: Category[], entries: Entry[], spent: number, limit: number): PieSlice[] {
  const bySpend = categories
    .map((category) => ({
      id: category.id,
      label: category.name,
      value: spentByCategory(entries, category.id),
      color: category.color,
    }))
    .filter((slice) => slice.value > 0)

  if (bySpend.length > 0) {
    const remaining = Math.max(0, limit - spent)
    if (remaining > 0 && limit > 0) {
      return [...bySpend, { id: "left", label: "Left", value: remaining, color: LEFT_COLOR }]
    }
    return bySpend
  }

  return categories
    .map((category) => ({
      id: category.id,
      label: category.name,
      value: category.limit,
      color: category.color,
    }))
    .filter((slice) => slice.value > 0)
}

/** One budget in a single row: what is left, and a tap to fold its categories away. */
export function BudgetHead({
  name,
  shared,
  categories,
  entries,
  spent,
  limit,
  open,
  controls,
  onToggle,
}: {
  name: string
  shared: boolean
  categories: Category[]
  entries: Entry[]
  spent: number
  limit: number
  open: boolean
  controls: string
  onToggle: () => void
}) {
  const over = limit > 0 && spent > limit
  return (
    <button
      type="button"
      className={over ? "budget-head over" : "budget-head"}
      aria-expanded={open}
      aria-controls={controls}
      onClick={onToggle}
    >
      <MiniPie slices={buildSlices(categories, entries, spent, limit)} />
      <span className="budget-head-copy">
        <span className="budget-head-name">
          {name}
          {shared ? <PeopleIcon /> : null}
        </span>
        <span className="budget-head-sub">
          {limit > 0 ? `${formatMoney(spent)} of ${formatMoney(limit)}` : "No limit"}
        </span>
      </span>
      <span className="budget-head-left">
        <strong>{formatMoney(limit > 0 ? Math.abs(limit - spent) : spent)}</strong>
        <span className="budget-head-sub">{limit > 0 ? (over ? "over" : "left") : "spent"}</span>
      </span>
      <ChevronIcon />
    </button>
  )
}
