export type Pane = "budget" | "history" | "debts" | "loans"
export type SidePane = "debts" | "loans"

export type Category = {
  id: string
  name: string
  /** Monthly budget limit (or event goal for temporary) in minor units (cents). 0 means no limit set. */
  limit: number
  /** Stable accent used in the pie and category cards. */
  color: string
  /** Event-style category shown with a Temp badge; kept out of monthly charts. */
  temporary: boolean
  /** Hidden from Budget after the event ends; spending is kept for later history. */
  archived: boolean
}

export const CATEGORY_COLORS = [
  "#57AB5A",
  "#6CB6FF",
  "#E3B341",
  "#F69D50",
  "#F47067",
  "#39C5CF",
  "#8B949E",
  "#B083F0",
  "#DB61A2",
  "#3FB950",
  "#58A6FF",
  "#D29922",
] as const

/** Pleasant mid-sat color for swatches / the color wheel — not neon, not muddy. */
export function randomNiceColor(avoid: Iterable<string> = []): string {
  const used = new Set(avoid)
  const free = CATEGORY_COLORS.filter((color) => !used.has(color))
  if (free.length > 0) return free[Math.floor(Math.random() * free.length)]
  const h = Math.floor(Math.random() * 360)
  const s = 0.48 + Math.random() * 0.32
  const v = 0.68 + Math.random() * 0.22
  return hsvToHex(h, s, v)
}

export function nextCategoryColor(categories: Category[]): string {
  return randomNiceColor(categories.map((category) => category.color))
}

function hsvToHex(h: number, s: number, v: number): string {
  const c = v * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = v - c
  let r = 0
  let g = 0
  let b = 0
  if (h < 60) [r, g, b] = [c, x, 0]
  else if (h < 120) [r, g, b] = [x, c, 0]
  else if (h < 180) [r, g, b] = [0, c, x]
  else if (h < 240) [r, g, b] = [0, x, c]
  else if (h < 300) [r, g, b] = [x, 0, c]
  else [r, g, b] = [c, 0, x]
  const toByte = (channel: number) => Math.round((channel + m) * 255).toString(16).padStart(2, "0")
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`.toUpperCase()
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
    temporary: category.temporary === true,
    archived: category.archived === true,
  }
}

export function monthlyCategories(categories: Category[]): Category[] {
  return categories.filter((category) => !category.temporary && !category.archived)
}

export function temporaryCategories(categories: Category[]): Category[] {
  return categories.filter((category) => category.temporary && !category.archived)
}

export type Entry = {
  id: string
  categoryId: string
  /** Amount spent in minor units (cents). Positive = expense. */
  amount: number
  date: string
  note: string
  /** Who logged it. Only set in the shared Family budget. */
  by?: EntryAuthor
}

export type EntryAuthor = { email: string; name: string }

/** One payment against a debt or loan. */
export type PartyPayment = {
  id: string
  /** Amount paid in minor units (cents). */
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
  /** ISO date the debt or loan began. */
  started: string
  payments: PartyPayment[]
  archived: boolean
  /** Whether the payment list is expanded in the UI. Persisted in JSON. */
  expanded: boolean
}

export const paneLabel: Record<Pane, string> = {
  budget: "Budget",
  history: "History",
  debts: "Debts",
  loans: "Loans",
}

export const panes: Pane[] = ["budget", "history", "debts", "loans"]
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

export function parseIso(iso: string): Date {
  const [year, month, day] = iso.split("-").map(Number)
  return new Date(year, month - 1, day)
}

export function formatToolbarDate(date: Date): string {
  return date.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" })
}

export function formatMonthDay(iso: string): string {
  const date = new Date(`${iso}T12:00:00`)
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" })
}

/** Month + day + year, for loans/debts that may span calendar years. */
export function formatMonthDayYear(iso: string): string {
  const date = new Date(`${iso}T12:00:00`)
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
}

export function formatMonthYear(date: Date): string {
  return date.toLocaleDateString("en-US", { month: "long", year: "numeric" })
}

export function formatMonthPrefix(prefix: string): string {
  const [year, month] = prefix.split("-").map(Number)
  if (!year || !month) return prefix
  return formatMonthYear(new Date(year, month - 1, 1))
}

/** Months that have at least one entry, newest first (`YYYY-MM`). */
export function monthsWithEntries(entries: Entry[]): string[] {
  const months = new Set<string>()
  for (const entry of entries) {
    if (entry.date.length >= 7) months.add(entry.date.slice(0, 7))
  }
  return [...months].sort((a, b) => (a < b ? 1 : a > b ? -1 : 0))
}

/** Calendar years that have spending, newest first (`YYYY`). */
export function yearsWithEntries(entries: Entry[]): string[] {
  const years = new Set<string>()
  for (const entry of entries) {
    if (entry.date.length >= 4) years.add(entry.date.slice(0, 4))
  }
  return [...years].sort((a, b) => (a < b ? 1 : a > b ? -1 : 0))
}

/** All twelve `YYYY-MM` prefixes for a calendar year. */
export function monthsInYear(year: string): string[] {
  return Array.from({ length: 12 }, (_, index) => `${year}-${String(index + 1).padStart(2, "0")}`)
}

export function shortMonthLabel(prefix: string): string {
  const [year, month] = prefix.split("-").map(Number)
  if (!year || !month) return prefix
  return new Date(year, month - 1, 1).toLocaleDateString("en-US", { month: "short" })
}

export function entriesForCategories(entries: Entry[], categories: Category[]): Entry[] {
  const ids = new Set(categories.map((category) => category.id))
  return entries.filter((entry) => ids.has(entry.categoryId))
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

export function spentInCategories(entries: Entry[], categories: Category[]): number {
  const ids = new Set(categories.map((category) => category.id))
  return entries.reduce((sum, entry) => (ids.has(entry.categoryId) ? sum + entry.amount : sum), 0)
}

export function totalSpent(entries: Entry[]): number {
  return entries.reduce((sum, entry) => sum + entry.amount, 0)
}

export function totalLimit(categories: Category[]): number {
  return categories.reduce((sum, category) => sum + category.limit, 0)
}

export function totalPartyAmount(parties: Party[]): number {
  return parties.filter((party) => !party.archived).reduce((sum, party) => sum + party.amount, 0)
}

/** Oldest start date first; missing dates last; name as tiebreaker. */
export function sortPartiesByStarted(parties: Party[]): Party[] {
  return [...parties].sort((a, b) => {
    const aStarted = a.started || "9999-99-99"
    const bStarted = b.started || "9999-99-99"
    if (aStarted !== bStarted) return aStarted < bStarted ? -1 : 1
    return a.name.localeCompare(b.name)
  })
}

export function normalizePartyPayment(item: Partial<PartyPayment> & Pick<PartyPayment, "id">): PartyPayment | null {
  if (typeof item.amount !== "number" || !Number.isFinite(item.amount) || item.amount <= 0) return null
  if (typeof item.date !== "string" || !item.date) return null
  return {
    id: item.id,
    amount: Math.round(item.amount),
    date: item.date,
    note: typeof item.note === "string" ? item.note : "",
  }
}

export function withPartyColor(party: Partial<Party> & Pick<Party, "id" | "name">, index: number): Party {
  const color =
    typeof party.color === "string" && /^#[0-9a-fA-F]{6}$/.test(party.color)
      ? party.color
      : CATEGORY_COLORS[index % CATEGORY_COLORS.length]
  const rawPayments = Array.isArray(party.payments) ? party.payments : []
  const payments = rawPayments.flatMap((item) => {
    if (!item || typeof item !== "object" || typeof item.id !== "string") return []
    const payment = normalizePartyPayment(item)
    return payment ? [payment] : []
  })
  const started =
    typeof party.started === "string" && /^\d{4}-\d{2}-\d{2}$/.test(party.started)
      ? party.started
      : payments.reduce((oldest, payment) => (payment.date < oldest ? payment.date : oldest), payments[0]?.date ?? "")
  return {
    id: party.id,
    name: party.name,
    amount: typeof party.amount === "number" && Number.isFinite(party.amount) ? Math.max(0, party.amount) : 0,
    color,
    started,
    payments,
    archived: party.archived === true,
    expanded: party.expanded === true,
  }
}

export function applyPartyPayment(party: Party, payment: Omit<PartyPayment, "id"> & { id?: string }): Party {
  const nextPayment: PartyPayment = {
    id: payment.id ?? newId(),
    amount: payment.amount,
    date: payment.date,
    note: payment.note,
  }
  const amount = Math.max(0, party.amount - nextPayment.amount)
  return {
    ...party,
    amount,
    payments: [nextPayment, ...party.payments],
    expanded: true,
  }
}

/** Undo a payment and put the amount back on the balance. */
export function removePartyPayment(party: Party, paymentId: string): Party {
  const payment = party.payments.find((item) => item.id === paymentId)
  if (!payment) return party
  return {
    ...party,
    amount: party.amount + payment.amount,
    payments: party.payments.filter((item) => item.id !== paymentId),
  }
}

export function nextPartyColor(parties: Party[]): string {
  return nextCategoryColor(
    parties.map((party) => ({
      id: party.id,
      name: party.name,
      limit: 0,
      color: party.color,
      temporary: false,
      archived: false,
    })),
  )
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
