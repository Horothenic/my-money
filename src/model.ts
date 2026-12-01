export type Pane = "budget" | "debts" | "loans"
export type SidePane = "debts" | "loans"

export type Category = {
  id: string
  name: string
  /** Monthly budget limit in minor units (cents). 0 means no limit set. */
  limit: number
  /** Stable accent used in the pie and category cards. */
  color: string
}

export const CATEGORY_COLORS = [
  "#57AB5A",
  "#6CB6FF",
  "#E3B341",
  "#F69D50",
  "#F47067",
  "#39C5CF",
  "#8B949E",
] as const

export function nextCategoryColor(categories: Category[]): string {
  const used = new Set(categories.map((category) => category.color))
  const free = CATEGORY_COLORS.find((color) => !used.has(color))
  if (free) return free
  return CATEGORY_COLORS[categories.length % CATEGORY_COLORS.length]
}

export function withCategoryColor(category: Partial<Category> & Pick<Category, "id" | "name">, index: number): Category {
  const color =
    typeof category.color === "string" && /^#[0-9a-fA-F]{6}$/.test(category.color)
      ? category.color
      : CATEGORY_COLORS[index % CATEGORY_COLORS.length]
  return {
    id: category.id,
    name: category.name,
    limit: typeof category.limit === "number" && Number.isFinite(category.limit) ? Math.max(0, category.limit) : 0,
    color,
  }
}

export type Entry = {
  id: string
  categoryId: string
  /** Amount spent in minor units (cents). Positive = expense. */
  amount: number
  date: string
  note: string
}

/** Someone you owe (debt) or someone who owes you (loan). */
export type Party = {
  id: string
  name: string
  /** Remaining balance in minor units (cents). */
  amount: number
  color: string
}

export const paneLabel: Record<Pane, string> = {
  budget: "Budget",
  debts: "Debts",
  loans: "Loans",
}

export const panes: Pane[] = ["budget", "debts", "loans"]
export const sidePanes: SidePane[] = ["debts", "loans"]

export function newId(): string {
  return crypto.randomUUID()
}

export function isoDate(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return `${year}-${month}-${day}`
}

export function formatToolbarDate(date: Date): string {
  return date.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" })
}

export function formatMonthDay(iso: string): string {
  const date = new Date(`${iso}T12:00:00`)
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" })
}

export function formatMonthYear(date: Date): string {
  return date.toLocaleDateString("en-US", { month: "long", year: "numeric" })
}

export function formatMoney(cents: number): string {
  return (cents / 100).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: cents % 100 === 0 ? 0 : 2,
  })
}

export function parseMoneyInput(raw: string): number | null {
  const cleaned = raw.trim().replace(/[$,\s]/g, "")
  if (!cleaned) return null
  const value = Number(cleaned)
  if (!Number.isFinite(value) || value < 0) return null
  return Math.round(value * 100)
}

export function spentByCategory(entries: Entry[], categoryId: string): number {
  return entries.reduce((sum, entry) => (entry.categoryId === categoryId ? sum + entry.amount : sum), 0)
}

export function totalSpent(entries: Entry[]): number {
  return entries.reduce((sum, entry) => sum + entry.amount, 0)
}

export function totalLimit(categories: Category[]): number {
  return categories.reduce((sum, category) => sum + category.limit, 0)
}

export function totalPartyAmount(parties: Party[]): number {
  return parties.reduce((sum, party) => sum + party.amount, 0)
}

export function withPartyColor(party: Partial<Party> & Pick<Party, "id" | "name">, index: number): Party {
  const color =
    typeof party.color === "string" && /^#[0-9a-fA-F]{6}$/.test(party.color)
      ? party.color
      : CATEGORY_COLORS[index % CATEGORY_COLORS.length]
  return {
    id: party.id,
    name: party.name,
    amount: typeof party.amount === "number" && Number.isFinite(party.amount) ? Math.max(0, party.amount) : 0,
    color,
  }
}

export function nextPartyColor(parties: Party[]): string {
  return nextCategoryColor(parties.map((party) => ({ id: party.id, name: party.name, limit: 0, color: party.color })))
}

export function formatEntryDay(iso: string): string {
  const date = new Date(`${iso}T12:00:00`)
  return date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })
}

export function monthPrefix(date = new Date()): string {
  return isoDate(date).slice(0, 7)
}

export function entriesInMonth(entries: Entry[], month = monthPrefix()): Entry[] {
  return entries.filter((entry) => entry.date.startsWith(month))
}

export function filterEntries(
  entries: Entry[],
  options: { categoryId: string | null; todayOnly: boolean; today?: string },
): Entry[] {
  const day = options.today ?? isoDate(new Date())
  return entries.filter((entry) => {
    if (options.categoryId && entry.categoryId !== options.categoryId) return false
    if (options.todayOnly && entry.date !== day) return false
    return true
  })
}

export function groupEntriesByDate(entries: Entry[]): Array<{ date: string; entries: Entry[]; total: number }> {
  const order: string[] = []
  const buckets = new Map<string, Entry[]>()
  const sorted = [...entries].sort((a, b) => {
    if (a.date === b.date) return 0
    return a.date < b.date ? 1 : -1
  })
  for (const entry of sorted) {
    const bucket = buckets.get(entry.date)
    if (bucket) bucket.push(entry)
    else {
      buckets.set(entry.date, [entry])
      order.push(entry.date)
    }
  }
  return order.map((date) => {
    const dayEntries = buckets.get(date) ?? []
    return { date, entries: dayEntries, total: totalSpent(dayEntries) }
  })
}
