import { moneyDocumentFromState, type MoneyDocument } from "./document"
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
const SOURCE_KEY = "my-money-source"
const DRIVE_FILE_KEY = "my-money-drive-file"
const DRIVE_BASE_KEY = "my-money-drive-base"

export type SourceId = "browser" | "drive"
export type StoredDriveFile = { id: string; name: string }

const sampleCategories: Category[] = [
  { id: "cat-food", name: "Food", limit: 450_00, color: "#57AB5A" },
  { id: "cat-transport", name: "Transport", limit: 180_00, color: "#6CB6FF" },
  { id: "cat-home", name: "Home", limit: 350_00, color: "#E3B341" },
]

/** Date within the current calendar month (clamped to that month’s last day). */
function monthDay(day: number): string {
  const now = new Date()
  const last = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()
  const date = new Date(now.getFullYear(), now.getMonth(), Math.min(Math.max(1, day), last))
  date.setHours(12, 0, 0, 0)
  return isoDate(date)
}

const sampleEntries: Entry[] = [
  // Week 1
  { id: "entry-01", categoryId: "cat-home", amount: 1450_00, date: monthDay(1), note: "Rent" },
  { id: "entry-02", categoryId: "cat-food", amount: 6_50, date: monthDay(1), note: "Coffee" },
  { id: "entry-03", categoryId: "cat-transport", amount: 45_00, date: monthDay(1), note: "Monthly transit pass" },
  { id: "entry-04", categoryId: "cat-food", amount: 68_40, date: monthDay(2), note: "Weekly groceries" },
  { id: "entry-05", categoryId: "cat-food", amount: 14_25, date: monthDay(2), note: "Lunch takeout" },
  { id: "entry-06", categoryId: "cat-home", amount: 89_00, date: monthDay(3), note: "Electricity bill" },
  { id: "entry-07", categoryId: "cat-transport", amount: 18_50, date: monthDay(3), note: "Rideshare to work" },
  { id: "entry-08", categoryId: "cat-food", amount: 9_75, date: monthDay(4), note: "Bakery" },
  { id: "entry-09", categoryId: "cat-food", amount: 32_00, date: monthDay(4), note: "Dinner with friends" },
  { id: "entry-10", categoryId: "cat-home", amount: 24_99, date: monthDay(5), note: "Household essentials" },
  { id: "entry-11", categoryId: "cat-transport", amount: 12_00, date: monthDay(5), note: "Parking" },
  { id: "entry-12", categoryId: "cat-food", amount: 11_50, date: monthDay(6), note: "Brunch" },
  { id: "entry-13", categoryId: "cat-food", amount: 55_80, date: monthDay(7), note: "Weekend groceries" },
  { id: "entry-14", categoryId: "cat-transport", amount: 28_00, date: monthDay(7), note: "Gas fill-up" },

  // Week 2
  { id: "entry-15", categoryId: "cat-home", amount: 65_00, date: monthDay(8), note: "Internet" },
  { id: "entry-16", categoryId: "cat-food", amount: 7_25, date: monthDay(8), note: "Coffee shop" },
  { id: "entry-17", categoryId: "cat-food", amount: 19_40, date: monthDay(9), note: "Office lunch" },
  { id: "entry-18", categoryId: "cat-transport", amount: 15_00, date: monthDay(9), note: "Uber home" },
  { id: "entry-19", categoryId: "cat-food", amount: 72_15, date: monthDay(10), note: "Groceries + produce" },
  { id: "entry-20", categoryId: "cat-home", amount: 42_00, date: monthDay(11), note: "Laundry detergent & paper" },
  { id: "entry-21", categoryId: "cat-food", amount: 26_50, date: monthDay(11), note: "Thai takeout" },
  { id: "entry-22", categoryId: "cat-transport", amount: 9_00, date: monthDay(12), note: "Metro day fare" },
  { id: "entry-23", categoryId: "cat-food", amount: 8_00, date: monthDay(12), note: "Snacks" },
  { id: "entry-24", categoryId: "cat-food", amount: 48_00, date: monthDay(13), note: "Date night dinner" },
  { id: "entry-25", categoryId: "cat-home", amount: 18_00, date: monthDay(14), note: "Lightbulbs" },
  { id: "entry-26", categoryId: "cat-transport", amount: 32_00, date: monthDay(14), note: "Gas" },
  { id: "entry-27", categoryId: "cat-food", amount: 61_20, date: monthDay(14), note: "Costco run" },

  // Week 3
  { id: "entry-28", categoryId: "cat-home", amount: 55_00, date: monthDay(15), note: "Water bill" },
  { id: "entry-29", categoryId: "cat-food", amount: 5_75, date: monthDay(15), note: "Coffee" },
  { id: "entry-30", categoryId: "cat-food", amount: 16_80, date: monthDay(16), note: "Sandwich shop" },
  { id: "entry-31", categoryId: "cat-transport", amount: 22_00, date: monthDay(16), note: "Rideshare airport drop" },
  { id: "entry-32", categoryId: "cat-food", amount: 39_90, date: monthDay(17), note: "Mid-month groceries" },
  { id: "entry-33", categoryId: "cat-home", amount: 120_00, date: monthDay(18), note: "Phone plan" },
  { id: "entry-34", categoryId: "cat-food", amount: 13_25, date: monthDay(18), note: "Delivery tip + meal" },
  { id: "entry-35", categoryId: "cat-transport", amount: 11_50, date: monthDay(19), note: "Parking downtown" },
  { id: "entry-36", categoryId: "cat-food", amount: 28_75, date: monthDay(19), note: "Sushi lunch" },
  { id: "entry-37", categoryId: "cat-food", amount: 9_50, date: monthDay(20), note: "Ice cream" },
  { id: "entry-38", categoryId: "cat-home", amount: 35_00, date: monthDay(21), note: "Kitchen supplies" },
  { id: "entry-39", categoryId: "cat-transport", amount: 40_00, date: monthDay(21), note: "Gas" },
  { id: "entry-40", categoryId: "cat-food", amount: 74_60, date: monthDay(21), note: "Big grocery haul" },

  // Week 4
  { id: "entry-41", categoryId: "cat-food", amount: 6_00, date: monthDay(22), note: "Morning coffee" },
  { id: "entry-42", categoryId: "cat-food", amount: 21_00, date: monthDay(22), note: "Work lunch" },
  { id: "entry-43", categoryId: "cat-home", amount: 27_50, date: monthDay(23), note: "Cleaning supplies" },
  { id: "entry-44", categoryId: "cat-transport", amount: 14_00, date: monthDay(23), note: "Uber to dinner" },
  { id: "entry-45", categoryId: "cat-food", amount: 54_30, date: monthDay(24), note: "Groceries" },
  { id: "entry-46", categoryId: "cat-food", amount: 18_90, date: monthDay(25), note: "Pizza night" },
  { id: "entry-47", categoryId: "cat-home", amount: 15_00, date: monthDay(25), note: "Trash bags / misc" },
  { id: "entry-48", categoryId: "cat-transport", amount: 9_50, date: monthDay(26), note: "Metro" },
  { id: "entry-49", categoryId: "cat-food", amount: 12_40, date: monthDay(26), note: "Cafe lunch" },
  { id: "entry-50", categoryId: "cat-food", amount: 45_00, date: monthDay(27), note: "Birthday dinner share" },
  { id: "entry-51", categoryId: "cat-home", amount: 80_00, date: monthDay(28), note: "Streaming + cloud" },
  { id: "entry-52", categoryId: "cat-transport", amount: 36_00, date: monthDay(28), note: "Gas end of month" },
  { id: "entry-53", categoryId: "cat-food", amount: 58_25, date: monthDay(28), note: "Final grocery run" },
  { id: "entry-54", categoryId: "cat-food", amount: 8_75, date: monthDay(29), note: "Snacks / drinks" },
  { id: "entry-55", categoryId: "cat-home", amount: 22_00, date: monthDay(30), note: "Hardware store" },
  { id: "entry-56", categoryId: "cat-food", amount: 33_50, date: monthDay(30), note: "Takeout" },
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

export function saveDriveSynced(doc: MoneyDocument, file: StoredDriveFile, base: string) {
  saveCategories(doc.categories)
  saveEntries(doc.entries)
  saveDebts(doc.debts)
  saveLoans(doc.loans)
  saveSource("drive")
  saveDriveFile(file)
  saveDriveBase(base)
}

export function applyMoneyDocument(doc: MoneyDocument) {
  saveCategories(doc.categories)
  saveEntries(doc.entries)
  saveDebts(doc.debts)
  saveLoans(doc.loans)
}

export function currentMoneyDocument(
  categories: Category[],
  entries: Entry[],
  debts: Party[],
  loans: Party[],
): MoneyDocument {
  return moneyDocumentFromState({ categories, entries, debts, loans })
}
