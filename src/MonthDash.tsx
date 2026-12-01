import { moneyStat, PieDash, type PieSlice } from "./PieDash"
import { spentByCategory, type Category, type Entry } from "./model"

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

export function MonthDash({
  categories,
  entries,
  spent,
  limit,
}: {
  categories: Category[]
  entries: Entry[]
  spent: number
  limit: number
}) {
  const overBudget = limit > 0 && spent > limit
  const left = Math.max(0, limit - spent)
  const over = overBudget ? spent - limit : 0
  return (
    <PieDash
      label="This month"
      slices={buildSlices(categories, entries, spent, limit)}
      stats={[
        moneyStat("Spent", spent),
        overBudget
          ? { label: "Over", value: moneyStat("Over", over).value, tone: "danger" }
          : { label: "Left", value: limit > 0 ? moneyStat("Left", left).value : "—" },
        { label: "Budget", value: limit > 0 ? moneyStat("Budget", limit).value : "—" },
      ]}
    />
  )
}
