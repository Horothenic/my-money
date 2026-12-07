import { withCategoryColor, withPartyColor, type Category, type Entry, type Party } from "./model"

export type ColumnLayout = {
  budget: number
  history: number
}

export const defaultColumnLayout: ColumnLayout = { budget: 480, history: 420 }

export type MoneyDocument = {
  version: 1
  categories: Category[]
  entries: Entry[]
  debts: Party[]
  loans: Party[]
  layout: ColumnLayout
  updatedAt: string
}

export function clampColumnWidth(value: number, fallback = 280): number {
  if (!Number.isFinite(value)) return fallback
  return Math.round(Math.min(Math.max(value, 280), 1600))
}

export function normalizeColumnLayout(raw: unknown): ColumnLayout {
  const data = raw && typeof raw === "object" ? (raw as Partial<ColumnLayout>) : {}
  return {
    budget: clampColumnWidth(
      typeof data.budget === "number" ? data.budget : defaultColumnLayout.budget,
      defaultColumnLayout.budget,
    ),
    history: clampColumnWidth(
      typeof data.history === "number" ? data.history : defaultColumnLayout.history,
      defaultColumnLayout.history,
    ),
  }
}

export function emptyMoneyDocument(): MoneyDocument {
  return {
    version: 1,
    categories: [],
    entries: [],
    debts: [],
    loans: [],
    layout: { ...defaultColumnLayout },
    updatedAt: "",
  }
}

export function moneyDocumentFromState(input: {
  categories: Category[]
  entries: Entry[]
  debts: Party[]
  loans: Party[]
  layout?: ColumnLayout
  updatedAt?: string
}): MoneyDocument {
  return {
    version: 1,
    categories: input.categories,
    entries: input.entries,
    debts: input.debts,
    loans: input.loans,
    layout: normalizeColumnLayout(input.layout ?? defaultColumnLayout),
    updatedAt: input.updatedAt ?? "",
  }
}

export function withUpdatedAt(doc: MoneyDocument, when = new Date()): MoneyDocument {
  return { ...doc, updatedAt: when.toISOString() }
}

/** Three-way merge so concurrent edits on different devices keep both sides' changes. */
export function mergeMoneyDocuments(base: MoneyDocument, local: MoneyDocument, remote: MoneyDocument): MoneyDocument {
  return {
    version: 1,
    categories: mergeById(base.categories, local.categories, remote.categories),
    entries: mergeById(base.entries, local.entries, remote.entries),
    debts: mergeById(base.debts, local.debts, remote.debts),
    loans: mergeById(base.loans, local.loans, remote.loans),
    layout: mergeColumnLayout(base.layout, local.layout, remote.layout),
    updatedAt: newerStamp(local.updatedAt, remote.updatedAt),
  }
}

export function serializeMoney(doc: MoneyDocument): string {
  return `${JSON.stringify(
    {
      version: 1,
      categories: doc.categories,
      entries: doc.entries,
      debts: doc.debts,
      loans: doc.loans,
      layout: normalizeColumnLayout(doc.layout),
      updatedAt: doc.updatedAt ?? "",
    },
    null,
    2,
  )}\n`
}

export function parseMoneyDocument(raw: string): MoneyDocument | null {
  if (raw.trim() === "") return emptyMoneyDocument()
  try {
    const data = JSON.parse(raw) as Partial<MoneyDocument>
    if (!data || typeof data !== "object") return null
    const categories = Array.isArray(data.categories)
      ? data.categories
          .filter((item): item is Category => !!item && typeof item.id === "string" && typeof item.name === "string")
          .map((item, index) => withCategoryColor(item, index))
      : []
    const entries = Array.isArray(data.entries)
      ? data.entries
          .filter(
            (item): item is Entry =>
              !!item &&
              typeof item.id === "string" &&
              typeof item.categoryId === "string" &&
              typeof item.amount === "number" &&
              typeof item.date === "string",
          )
          .map((item) => ({
            id: item.id,
            categoryId: item.categoryId,
            amount: item.amount,
            date: item.date,
            note: typeof item.note === "string" ? item.note : "",
          }))
      : []
    const debts = Array.isArray(data.debts)
      ? data.debts
          .filter((item): item is Party => !!item && typeof item.id === "string" && typeof item.name === "string")
          .map((item, index) => withPartyColor(item, index))
      : []
    const loans = Array.isArray(data.loans)
      ? data.loans
          .filter((item): item is Party => !!item && typeof item.id === "string" && typeof item.name === "string")
          .map((item, index) => withPartyColor(item, index))
      : []
    const updatedAt = typeof data.updatedAt === "string" ? data.updatedAt : ""
    return {
      version: 1,
      categories,
      entries,
      debts,
      loans,
      layout: normalizeColumnLayout(data.layout),
      updatedAt,
    }
  } catch {
    return null
  }
}

export function moneyHasData(doc: MoneyDocument): boolean {
  return doc.categories.length > 0 || doc.entries.length > 0 || doc.debts.length > 0 || doc.loans.length > 0
}

function mergeColumnLayout(base: ColumnLayout, local: ColumnLayout, remote: ColumnLayout): ColumnLayout {
  return {
    budget: mergeScalar(base.budget, local.budget, remote.budget),
    history: mergeScalar(base.history, local.history, remote.history),
  }
}

function mergeScalar(base: number, local: number, remote: number): number {
  if (local === remote) return local
  if (local === base) return remote
  if (remote === base) return local
  return local
}

function mergeById<T extends { id: string }>(base: T[], local: T[], remote: T[]): T[] {
  const baseMap = indexById(base)
  const localMap = indexById(local)
  const remoteMap = indexById(remote)
  const ids = new Set([...baseMap.keys(), ...localMap.keys(), ...remoteMap.keys()])
  const merged: T[] = []
  for (const id of ids) {
    const baseItem = baseMap.get(id)
    const localItem = localMap.get(id)
    const remoteItem = remoteMap.get(id)
    if (localItem && remoteItem) {
      if (stableEqual(localItem, remoteItem) || !baseItem || stableEqual(baseItem, remoteItem)) merged.push(localItem)
      else if (stableEqual(baseItem, localItem)) merged.push(remoteItem)
      else merged.push(localItem)
      continue
    }
    if (localItem && !remoteItem) {
      if (!baseItem || !stableEqual(baseItem, localItem)) merged.push(localItem)
      continue
    }
    if (!localItem && remoteItem) {
      if (!baseItem || !stableEqual(baseItem, remoteItem)) merged.push(remoteItem)
    }
  }
  return merged
}

function indexById<T extends { id: string }>(items: T[]): Map<string, T> {
  const map = new Map<string, T>()
  for (const item of items) map.set(item.id, item)
  return map
}

function stableEqual(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right)
}

function newerStamp(left: string, right: string): string {
  if (!left) return right
  if (!right) return left
  return left >= right ? left : right
}
