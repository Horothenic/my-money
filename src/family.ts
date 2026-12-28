import { withCategoryColor, type Category, type Entry, type EntryAuthor } from "./model"

/** Every shared item carries the time it last changed, so two people can edit without a common base. */
export type FamilyCategory = Category & { at: number }
export type FamilyEntry = Entry & { at: number }

export type FamilyDocument = {
  version: 1
  kind: "family"
  categories: FamilyCategory[]
  entries: FamilyEntry[]
  /** Deleted ids and when. An item missing without a mark here was never seen, not deleted. */
  removed: Record<string, number>
  /** When the category order last changed. */
  orderAt: number
}

export function emptyFamily(): FamilyDocument {
  return { version: 1, kind: "family", categories: [], entries: [], removed: {}, orderAt: 0 }
}

/**
 * Newest change wins per item. Commutative and repeatable: if two saves collide and one is
 * overwritten in Drive, the phone that lost still has its change and writes it back next sync.
 */
export function mergeFamily(a: FamilyDocument, b: FamilyDocument): FamilyDocument {
  const removed: Record<string, number> = {}
  for (const id of [...new Set([...Object.keys(a.removed), ...Object.keys(b.removed)])].sort()) {
    removed[id] = Math.max(a.removed[id] ?? 0, b.removed[id] ?? 0)
  }
  const categories = mergeItems(a.categories, b.categories, removed)
  const [first, second] = orderRank(a) >= orderRank(b) ? [a, b] : [b, a]
  const ordered: FamilyCategory[] = []
  for (const { id } of [...first.categories, ...second.categories]) {
    const item = categories.get(id)
    if (!item) continue
    ordered.push(item)
    categories.delete(id)
  }
  const entries = [...mergeItems(a.entries, b.entries, removed).values()].sort(
    (x, y) => compare(y.date, x.date) || y.at - x.at || compare(x.id, y.id),
  )
  return { version: 1, kind: "family", categories: ordered, entries, removed, orderAt: Math.max(a.orderAt, b.orderAt) }
}

/** Turn an edited list into a new document, stamping only what really changed. */
export function editFamily(
  doc: FamilyDocument,
  next: { categories?: Category[]; entries?: Entry[] },
  now = Date.now(),
): FamilyDocument {
  const removed = { ...doc.removed }
  const categories = next.categories ? stamp(doc.categories, next.categories, removed, now) : doc.categories
  const entries = next.entries ? stamp(doc.entries, next.entries, removed, now) : doc.entries
  const reordered = ids(categories) !== ids(doc.categories)
  return { ...doc, categories, entries, removed, orderAt: reordered ? Math.max(now, doc.orderAt + 1) : doc.orderAt }
}

export function serializeFamily(doc: FamilyDocument): string {
  return `${JSON.stringify(doc, null, 2)}\n`
}

export function sameFamily(a: FamilyDocument, b: FamilyDocument): boolean {
  return serializeFamily(mergeFamily(a, emptyFamily())) === serializeFamily(mergeFamily(b, emptyFamily()))
}

export function parseFamily(raw: string): FamilyDocument | null {
  try {
    const data = JSON.parse(raw) as Partial<FamilyDocument> | null
    if (!data || data.kind !== "family" || data.version !== 1) return null
    if (!Array.isArray(data.categories) || !Array.isArray(data.entries)) return null
    const removed: Record<string, number> = {}
    for (const [id, at] of Object.entries(data.removed ?? {})) if (typeof at === "number") removed[id] = at
    return {
      version: 1,
      kind: "family",
      categories: data.categories
        .filter((item) => !!item && typeof item.id === "string" && typeof item.name === "string")
        .map((item, index) => ({ ...withCategoryColor(item, index), at: stampOf(item.at) })),
      entries: data.entries
        .filter(
          (item) =>
            !!item &&
            typeof item.id === "string" &&
            typeof item.categoryId === "string" &&
            typeof item.amount === "number" &&
            typeof item.date === "string",
        )
        .map((item) => {
          const by = parseAuthor(item.by)
          return {
            id: item.id,
            categoryId: item.categoryId,
            amount: item.amount,
            date: item.date,
            note: typeof item.note === "string" ? item.note : "",
            ...(by ? { by } : {}),
            at: stampOf(item.at),
          }
        }),
      removed,
      orderAt: stampOf(data.orderAt),
    }
  } catch {
    return null
  }
}

/** Spending whose category the other person just deleted stays out of totals. */
export function visibleFamilyEntries(doc: FamilyDocument): Entry[] {
  const known = new Set(doc.categories.map((category) => category.id))
  return doc.entries.filter((entry) => known.has(entry.categoryId))
}

export function authorLabel(by: EntryAuthor | undefined, myEmail: string | null): string | null {
  if (!by) return null
  if (myEmail && by.email === myEmail) return "You"
  return by.name.split(" ")[0] || by.email
}

function parseAuthor(value: unknown): EntryAuthor | null {
  const by = value as Partial<EntryAuthor> | undefined
  return by && typeof by.email === "string" && typeof by.name === "string" ? { email: by.email, name: by.name } : null
}

function stampOf(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0
}

function stamp<T extends { id: string }>(
  previous: Array<T & { at: number }>,
  next: T[],
  removed: Record<string, number>,
  now: number,
): Array<T & { at: number }> {
  const before = new Map(previous.map((item) => [item.id, item]))
  const result = next.map((item) => {
    const old = before.get(item.id)
    before.delete(item.id)
    if (old && content(old) === content(item)) return old
    return { ...item, at: Math.max(now, (old?.at ?? 0) + 1, (removed[item.id] ?? 0) + 1) }
  })
  for (const gone of before.values()) removed[gone.id] = Math.max(now, gone.at)
  return result
}

function mergeItems<T extends { id: string; at: number }>(a: T[], b: T[], removed: Record<string, number>): Map<string, T> {
  const result = new Map<string, T>()
  for (const item of [...a, ...b]) {
    if (item.at <= (removed[item.id] ?? -1)) continue
    const other = result.get(item.id)
    if (!other || item.at > other.at || (item.at === other.at && content(item) > content(other))) result.set(item.id, item)
  }
  return result
}

/** Key order must not matter: an edited object can list its fields differently. */
function content(item: object): string {
  return JSON.stringify(Object.entries(item).filter(([key]) => key !== "at").sort(([a], [b]) => compare(a, b)))
}

function ids(items: Array<{ id: string }>): string {
  return items.map((item) => item.id).join(" ")
}

function orderRank(doc: FamilyDocument): string {
  return `${String(doc.orderAt).padStart(16, "0")} ${ids(doc.categories)}`
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}
