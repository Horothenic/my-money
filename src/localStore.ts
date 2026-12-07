import {
  defaultColumnLayout,
  moneyDocumentFromState,
  normalizeColumnLayout,
  type ColumnLayout,
  type MoneyDocument,
} from "./document"
import {
  isoDate,
  withCategoryColor,
  withPartyColor,
  type Category,
  type Entry,
  type Party,
} from "./model"

const CATEGORIES_KEY = "my-money-categories"
const ENTRIES_KEY = "my-money-entries"
const DEBTS_KEY = "my-money-debts"
const LOANS_KEY = "my-money-loans"
const LAYOUT_KEY = "my-money-layout"
const LEGACY_BUDGET_WIDTH_KEY = "my-money-budget-width"
const SOURCE_KEY = "my-money-source"
const DRIVE_FILE_KEY = "my-money-drive-file"
const DRIVE_BASE_KEY = "my-money-drive-base"

export type SourceId = "browser" | "drive"
export type StoredDriveFile = { id: string; name: string }

const sampleCategories: Category[] = [
  { id: "cat-food", name: "Food", limit: 450_00, color: "#57AB5A", temporary: false, archived: false },
  { id: "cat-transport", name: "Transport", limit: 180_00, color: "#6CB6FF", temporary: false, archived: false },
  { id: "cat-home", name: "Home", limit: 350_00, color: "#E3B341", temporary: false, archived: false },
  { id: "cat-navidad", name: "Navidad", limit: 800_00, color: "#DB61A2", temporary: true, archived: false },
]

/** Date in a month offset from today (0 = current). Day is clamped to that month’s length. */
function monthDayAt(monthsAgo: number, day: number): string {
  const now = new Date()
  const anchor = new Date(now.getFullYear(), now.getMonth() - monthsAgo, 1)
  const last = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0).getDate()
  const date = new Date(anchor.getFullYear(), anchor.getMonth(), Math.min(Math.max(1, day), last))
  date.setHours(12, 0, 0, 0)
  return isoDate(date)
}

function monthDay(day: number): string {
  return monthDayAt(0, day)
}

/**
 * Demo year slice: Oct under budget, Nov near envelope, Dec over with a Temp.
 * Monthly envelope from Food+Transport+Home = $980.
 */
const sampleEntries: Entry[] = [
  // October — under (~$812)
  { id: "entry-oct-01", categoryId: "cat-home", amount: 210_00, date: monthDayAt(2, 2), note: "Utilities" },
  { id: "entry-oct-02", categoryId: "cat-food", amount: 62_00, date: monthDayAt(2, 4), note: "Groceries" },
  { id: "entry-oct-03", categoryId: "cat-transport", amount: 40_00, date: monthDayAt(2, 5), note: "Transit pass" },
  { id: "entry-oct-04", categoryId: "cat-food", amount: 48_50, date: monthDayAt(2, 9), note: "Dinner out" },
  { id: "entry-oct-05", categoryId: "cat-home", amount: 65_00, date: monthDayAt(2, 11), note: "Internet" },
  { id: "entry-oct-06", categoryId: "cat-transport", amount: 32_00, date: monthDayAt(2, 14), note: "Gas" },
  { id: "entry-oct-07", categoryId: "cat-food", amount: 71_00, date: monthDayAt(2, 17), note: "Weekly groceries" },
  { id: "entry-oct-08", categoryId: "cat-home", amount: 38_00, date: monthDayAt(2, 20), note: "Household" },
  { id: "entry-oct-09", categoryId: "cat-food", amount: 55_00, date: monthDayAt(2, 23), note: "Groceries" },
  { id: "entry-oct-10", categoryId: "cat-transport", amount: 28_00, date: monthDayAt(2, 26), note: "Parking" },
  { id: "entry-oct-11", categoryId: "cat-food", amount: 62_50, date: monthDayAt(2, 28), note: "Costco run" },

  // November — near budget (~$946)
  { id: "entry-nov-01", categoryId: "cat-home", amount: 220_00, date: monthDayAt(1, 1), note: "Utilities" },
  { id: "entry-nov-02", categoryId: "cat-food", amount: 70_00, date: monthDayAt(1, 3), note: "Weekly groceries" },
  { id: "entry-nov-03", categoryId: "cat-transport", amount: 45_00, date: monthDayAt(1, 4), note: "Transit pass" },
  { id: "entry-nov-04", categoryId: "cat-food", amount: 38_00, date: monthDayAt(1, 7), note: "Takeout" },
  { id: "entry-nov-05", categoryId: "cat-home", amount: 65_00, date: monthDayAt(1, 8), note: "Internet" },
  { id: "entry-nov-06", categoryId: "cat-transport", amount: 36_00, date: monthDayAt(1, 11), note: "Gas" },
  { id: "entry-nov-07", categoryId: "cat-food", amount: 82_00, date: monthDayAt(1, 14), note: "Thanksgiving groceries" },
  { id: "entry-nov-08", categoryId: "cat-food", amount: 95_00, date: monthDayAt(1, 16), note: "Family dinner" },
  { id: "entry-nov-09", categoryId: "cat-home", amount: 48_00, date: monthDayAt(1, 18), note: "Household" },
  { id: "entry-nov-10", categoryId: "cat-transport", amount: 42_00, date: monthDayAt(1, 21), note: "Rideshare" },
  { id: "entry-nov-11", categoryId: "cat-food", amount: 64_00, date: monthDayAt(1, 24), note: "Groceries" },
  { id: "entry-nov-12", categoryId: "cat-food", amount: 58_00, date: monthDayAt(1, 27), note: "Weekend groceries" },
  { id: "entry-nov-13", categoryId: "cat-home", amount: 28_00, date: monthDayAt(1, 29), note: "Supplies" },
  { id: "entry-nov-14", categoryId: "cat-transport", amount: 55_00, date: monthDayAt(1, 30), note: "Airport run" },

  // December — over with Temp (~$928 normal + Temp)
  { id: "entry-01", categoryId: "cat-home", amount: 220_00, date: monthDay(1), note: "Utilities" },
  { id: "entry-02", categoryId: "cat-food", amount: 68_40, date: monthDay(2), note: "Weekly groceries" },
  { id: "entry-03", categoryId: "cat-transport", amount: 45_00, date: monthDay(2), note: "Transit pass" },
  { id: "entry-04", categoryId: "cat-food", amount: 32_00, date: monthDay(4), note: "Dinner out" },
  { id: "entry-05", categoryId: "cat-home", amount: 65_00, date: monthDay(5), note: "Internet" },
  { id: "entry-06", categoryId: "cat-transport", amount: 28_00, date: monthDay(6), note: "Gas" },
  { id: "entry-07", categoryId: "cat-food", amount: 74_60, date: monthDay(8), note: "Big grocery haul" },
  { id: "entry-08", categoryId: "cat-food", amount: 48_00, date: monthDay(10), note: "Date night" },
  { id: "entry-09", categoryId: "cat-transport", amount: 40_00, date: monthDay(12), note: "Gas" },
  { id: "entry-10", categoryId: "cat-home", amount: 42_00, date: monthDay(14), note: "Household" },
  { id: "entry-11", categoryId: "cat-food", amount: 55_80, date: monthDay(16), note: "Weekend groceries" },
  { id: "entry-12", categoryId: "cat-navidad", amount: 410_00, date: monthDay(18), note: "Decor" },
  { id: "entry-13", categoryId: "cat-transport", amount: 35_00, date: monthDay(20), note: "Rideshare" },
  { id: "entry-14", categoryId: "cat-home", amount: 18_00, date: monthDay(22), note: "Supplies" },
  { id: "entry-15", categoryId: "cat-food", amount: 54_30, date: monthDay(24), note: "Groceries" },
  { id: "entry-16", categoryId: "cat-navidad", amount: 320_00, date: monthDay(25), note: "Gifts" },
  { id: "entry-17", categoryId: "cat-navidad", amount: 200_00, date: monthDay(26), note: "Dinner" },
  { id: "entry-18", categoryId: "cat-food", amount: 58_25, date: monthDay(28), note: "Final grocery run" },
  { id: "entry-19", categoryId: "cat-food", amount: 33_50, date: monthDay(29), note: "Takeout" },
]

const sampleDebts: Party[] = [
  {
    id: "debt-card",
    name: "Credit card",
    amount: 1200_00,
    color: "#F47067",
    started: "2026-09-01",
    payments: [],
    archived: false,
    expanded: false,
  },
  {
    id: "debt-friend",
    name: "Alex",
    amount: 250_00,
    color: "#F69D50",
    started: "2026-11-10",
    payments: [],
    archived: false,
    expanded: false,
  },
]

const sampleLoans: Party[] = [
  {
    id: "loan-sam",
    name: "Sam",
    amount: 180_00,
    color: "#57AB5A",
    started: "2026-11-12",
    payments: [
      { id: "pay-sam-1", amount: 40_00, date: "2026-12-01", note: "Cash repayment" },
      { id: "pay-sam-2", amount: 30_00, date: "2026-11-20", note: "Transfer" },
    ],
    archived: false,
    expanded: true,
  },
  {
    id: "loan-jordan",
    name: "Jordan",
    amount: 75_00,
    color: "#6CB6FF",
    started: "2026-11-28",
    payments: [],
    archived: false,
    expanded: false,
  },
]

export function loadCategories(): Category[] {
  try {
    const raw = localStorage.getItem(CATEGORIES_KEY)
    if (!raw) return sampleCategories
    const data = JSON.parse(raw) as Category[]
    if (!Array.isArray(data)) return sampleCategories
    return data
      .filter((item) => item && typeof item.id === "string" && typeof item.name === "string")
      .map((item, index) => withCategoryColor(item, index))
  } catch {
    return sampleCategories
  }
}

export function saveCategories(categories: Category[]) {
  try {
    localStorage.setItem(CATEGORIES_KEY, JSON.stringify(categories))
  } catch {
    /* Storage can be blocked in a private window. */
  }
}

export function loadEntries(): Entry[] {
  try {
    const raw = localStorage.getItem(ENTRIES_KEY)
    if (!raw) return sampleEntries
    const data = JSON.parse(raw) as Entry[]
    if (!Array.isArray(data)) return sampleEntries
    return data.filter((item) => item && typeof item.id === "string" && typeof item.categoryId === "string")
  } catch {
    return sampleEntries
  }
}

export function saveEntries(entries: Entry[]) {
  try {
    localStorage.setItem(ENTRIES_KEY, JSON.stringify(entries))
  } catch {
    /* Storage can be blocked in a private window. */
  }
}

function loadParties(key: string, fallback: Party[]): Party[] {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return fallback
    const data = JSON.parse(raw) as Party[]
    if (!Array.isArray(data)) return fallback
    return data
      .filter((item) => item && typeof item.id === "string" && typeof item.name === "string")
      .map((item, index) => withPartyColor(item, index))
  } catch {
    return fallback
  }
}

function saveParties(key: string, parties: Party[]) {
  try {
    localStorage.setItem(key, JSON.stringify(parties))
  } catch {
    /* Storage can be blocked in a private window. */
  }
}

export function loadDebts(): Party[] {
  return loadParties(DEBTS_KEY, sampleDebts)
}

export function saveDebts(debts: Party[]) {
  saveParties(DEBTS_KEY, debts)
}

export function loadLoans(): Party[] {
  return loadParties(LOANS_KEY, sampleLoans)
}

export function saveLoans(loans: Party[]) {
  saveParties(LOANS_KEY, loans)
}

export function loadSource(): SourceId {
  try {
    const value = localStorage.getItem(SOURCE_KEY)
    if (value === "drive" || value === "browser") return value
  } catch {
    /* Storage can be blocked in a private window. */
  }
  return "browser"
}

export function saveSource(source: SourceId) {
  try {
    localStorage.setItem(SOURCE_KEY, source)
  } catch {
    /* Storage can be blocked in a private window. */
  }
}

export function loadDriveFile(): StoredDriveFile | null {
  try {
    const raw = localStorage.getItem(DRIVE_FILE_KEY)
    if (!raw) return null
    const data = JSON.parse(raw) as StoredDriveFile
    if (!data || typeof data.id !== "string" || typeof data.name !== "string") return null
    return data
  } catch {
    return null
  }
}

export function saveDriveFile(file: StoredDriveFile | null) {
  try {
    if (!file) localStorage.removeItem(DRIVE_FILE_KEY)
    else localStorage.setItem(DRIVE_FILE_KEY, JSON.stringify(file))
  } catch {
    /* Storage can be blocked in a private window. */
  }
}

export function loadDriveBase(): string | null {
  try {
    const value = localStorage.getItem(DRIVE_BASE_KEY)
    return value && value.trim() !== "" ? value : null
  } catch {
    return null
  }
}

export function saveDriveBase(base: string | null) {
  try {
    if (!base) localStorage.removeItem(DRIVE_BASE_KEY)
    else localStorage.setItem(DRIVE_BASE_KEY, base)
  } catch {
    /* Storage can be blocked in a private window. */
  }
}

export function loadLayout(): ColumnLayout {
  try {
    const raw = localStorage.getItem(LAYOUT_KEY)
    if (raw) return normalizeColumnLayout(JSON.parse(raw) as Partial<ColumnLayout>)
    const legacy = localStorage.getItem(LEGACY_BUDGET_WIDTH_KEY)
    if (legacy) {
      const budget = Number(legacy)
      if (Number.isFinite(budget)) {
        return normalizeColumnLayout({ budget, history: defaultColumnLayout.history })
      }
    }
  } catch {
    /* Storage can be blocked in a private window. */
  }
  return { ...defaultColumnLayout }
}

export function saveLayout(layout: ColumnLayout) {
  try {
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(normalizeColumnLayout(layout)))
    localStorage.removeItem(LEGACY_BUDGET_WIDTH_KEY)
  } catch {
    /* Storage can be blocked in a private window. */
  }
}

export function saveDriveSynced(doc: MoneyDocument, file: StoredDriveFile, base: string) {
  saveCategories(doc.categories)
  saveEntries(doc.entries)
  saveDebts(doc.debts)
  saveLoans(doc.loans)
  saveLayout(doc.layout)
  saveSource("drive")
  saveDriveFile(file)
  saveDriveBase(base)
}

export function applyMoneyDocument(doc: MoneyDocument) {
  saveCategories(doc.categories)
  saveEntries(doc.entries)
  saveDebts(doc.debts)
  saveLoans(doc.loans)
  saveLayout(doc.layout)
}

export function currentMoneyDocument(
  categories: Category[],
  entries: Entry[],
  debts: Party[],
  loans: Party[],
  layout: ColumnLayout = loadLayout(),
): MoneyDocument {
  return moneyDocumentFromState({ categories, entries, debts, loans, layout })
}
