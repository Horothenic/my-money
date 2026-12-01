import { withCategoryColor, withPartyColor, type Category, type Entry, type Party } from "./model"

export type MoneyDocument = {
  version: 1
  categories: Category[]
  entries: Entry[]
  debts: Party[]
  loans: Party[]
}

export function emptyMoneyDocument(): MoneyDocument {
  return { version: 1, categories: [], entries: [], debts: [], loans: [] }
}

export function moneyDocumentFromState(input: {
  categories: Category[]
  entries: Entry[]
  debts: Party[]
  loans: Party[]
}): MoneyDocument {
  return {
    version: 1,
    categories: input.categories,
    entries: input.entries,
    debts: input.debts,
    loans: input.loans,
  }
}

export function serializeMoney(doc: MoneyDocument): string {
  return `${JSON.stringify({
    version: 1,
    categories: doc.categories,
    entries: doc.entries,
    debts: doc.debts,
    loans: doc.loans,
  }, null, 2)}\n`
}

export function parseMoneyDocument(raw: string): MoneyDocument | null {
  try {
    const data = JSON.parse(raw) as Partial<MoneyDocument>
    if (!data || typeof data !== "object") return null
    const categories = Array.isArray(data.categories)
      ? data.categories
          .filter((item): item is Category => !!item && typeof item.id === "string" && typeof item.name === "string")
          .map((item, index) => withCategoryColor(item, index))
      : []
    const entries = Array.isArray(data.entries)
      ? data.entries.filter(
          (item): item is Entry =>
            !!item &&
            typeof item.id === "string" &&
            typeof item.categoryId === "string" &&
            typeof item.amount === "number" &&
            typeof item.date === "string",
        ).map((item) => ({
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
    return { version: 1, categories, entries, debts, loans }
  } catch {
    return null
  }
}

export function moneyHasData(doc: MoneyDocument): boolean {
  return doc.categories.length > 0 || doc.entries.length > 0 || doc.debts.length > 0 || doc.loans.length > 0
}
