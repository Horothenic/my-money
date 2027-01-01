import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react"
import {
  clampColumnWidth,
  emptyMoneyDocument,
  moneyDocumentFromState,
  moneyHasData,
  normalizeColumnLayout,
  serializeMoney,
  type ColumnLayout,
  type MoneyDocument,
} from "./document"
import {
  claimDriveSessionFromUrl,
  clearDriveToken,
  commitDriveMoney,
  currentDriveToken,
  driveConfigured,
  driveErrorMessage,
  driveNeedsSignIn,
  driveSignInCancelled,
  driveTokenForSave,
  driveTokenFresh,
  ensureDriveToken,
  hasDriveSession,
  loadGoogleIdentity,
  openDriveMoney,
  requestDriveToken,
  type DriveSync,
} from "./drive"
import { ArchiveIcon, CloseIcon, GearIcon, ListIcon, PlusIcon, RefreshIcon, SettingsIcon } from "./Icons"
import { Logo } from "./Logo"
import {
  loadCategories,
  loadDebts,
  loadDriveBase,
  loadDriveFile,
  loadEntries,
  loadLayout,
  loadLoans,
  loadSource,
  saveCategories,
  saveDebts,
  saveDriveBase,
  saveDriveFile,
  saveDriveSynced,
  saveEntries,
  saveLayout,
  saveLoans,
  saveSource,
  type SourceId,
  type StoredDriveFile,
} from "./localStore"
import { authorLabel } from "./family"
import { BudgetHead } from "./MonthDash"
import {
  applyPartyPayment,
  entriesForCategories,
  entriesInMonth,
  filterEntries,
  formatEntryDay,
  formatMoney,
  formatMonthDay,
  formatMonthDayYear,
  formatMonthPrefix,
  formatMonthYear,
  formatToolbarDate,
  groupEntriesByDate,
  isoDate,
  monthPrefix,
  monthlyCategories,
  monthsInYear,
  newId,
  nextCategoryColor,
  nextPartyColor,
  paneLabel,
  panes,
  parseMoneyInput,
  removePartyPayment,
  shortMonthLabel,
  sidePanes,
  sortPartiesByStarted,
  spentByCategory,
  spentInCategories,
  temporaryCategories,
  totalLimit,
  totalPartyAmount,
  totalSpent,
  yearsWithEntries,
  type Category,
  type Entry,
  type Pane,
  type Party,
  type PartyPayment,
  type SidePane,
} from "./model"
import { moneyStat, PieDash } from "./PieDash"
import { ColorDialog, DateDialog } from "./Pickers"
import { usePopupExit } from "./popupExit"
import { Settings } from "./Settings"
import { rememberTheme, storedTheme, type ThemeName } from "./theme"
import { useFamily } from "./useFamily"

const PANE_KEY = "my-money-pane"
const SIDE_KEY = "my-money-side"
const FOLDED_KEY = "my-money-budget-folded"
const DUO_WIDTH_KEY = "my-money-duo-width"
const REFRESH_EVERY_MS = 15_000
const SIDE_MIN = 260
const today = isoDate(new Date())
const toolbarDate = formatToolbarDate(new Date())
const monthLabel = formatMonthYear(new Date())

type BudgetId = "personal" | "family"
type BudgetGroup = { id: BudgetId; categories: Category[]; entries: Entry[] }
const budgetLabel: Record<BudgetId, string> = { personal: "Personal", family: "Family" }

function storedFolded(): BudgetId[] {
  try {
    const value = JSON.parse(localStorage.getItem(FOLDED_KEY) ?? "[]") as unknown
    return Array.isArray(value) ? value.filter((id): id is BudgetId => id === "personal" || id === "family") : []
  } catch {
    return []
  }
}

function storedPane(): Pane {
  try {
    const value = localStorage.getItem(PANE_KEY)
    if (value === "budget" || value === "history" || value === "debts" || value === "loans") return value
    if (value === "flow") return "budget"
  } catch {
    /* Storage can be blocked in a private window. */
  }
  return "history"
}

function storedSide(): SidePane {
  try {
    const value = localStorage.getItem(SIDE_KEY)
    if (value === "debts" || value === "loans") return value
    const pane = localStorage.getItem(PANE_KEY)
    if (pane === "loans") return "loans"
  } catch {
    /* Storage can be blocked in a private window. */
  }
  return "loans"
}

export function App() {
  const [pane, setPane] = useState<Pane>(storedPane)
  const [historyBackTick, setHistoryBackTick] = useState(0)
  const [side, setSide] = useState<SidePane>(storedSide)
  const [theme, setTheme] = useState<ThemeName>(storedTheme)
  const [budgetSettingsOpen, setBudgetSettingsOpen] = useState(false)
  const [entriesOpen, setEntriesOpen] = useState(false)
  const [partyPanel, setPartyPanel] = useState<"list" | "archive" | "settings">("list")
  const [addingParty, setAddingParty] = useState(false)
  const [paymentPartyId, setPaymentPartyId] = useState<string | null>(null)
  const [categories, setCategories] = useState<Category[]>(loadCategories)
  const [entries, setEntries] = useState<Entry[]>(loadEntries)
  const [debts, setDebts] = useState<Party[]>(loadDebts)
  const [loans, setLoans] = useState<Party[]>(loadLoans)
  const [source, setSource] = useState<SourceId>(loadSource)
  const family = useFamily(source === "drive")
  const familyRef = useRef(family)
  familyRef.current = family
  const leaveUnsaved = useRef(false)
  // An invite link lands straight on the place to accept it.
  const [settingsOpen, setSettingsOpen] = useState(() => family.invite !== null && !family.link)
  const [driveFileName, setDriveFileName] = useState<string | null>(() => loadDriveFile()?.name ?? null)
  const [connectingDrive, setConnectingDrive] = useState(false)
  const [driveNote, setDriveNote] = useState("")
  const [driveBanner, setDriveBanner] = useState<{ kind: "conflict" | "signin" | "error"; message: string } | null>(null)
  const [driveConnectChoice, setDriveConnectChoice] = useState<{ token: string; gen: number } | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const refreshingRef = useRef(false)
  const [spendCategoryId, setSpendCategoryId] = useState<string | null>(null)
  const [historyJump, setHistoryJump] = useState<{
    month: string
    categoryId: string
    tick: number
  } | null>(null)
  const [layout, setLayout] = useState<ColumnLayout>(loadLayout)
  const [duoWidth, setDuoWidth] = useState<number | null>(storedDuoWidth)
  const [dragging, setDragging] = useState(false)
  const columnsRef = useRef<HTMLDivElement>(null)
  const sourceRef = useRef(source)
  const driveFileRef = useRef<StoredDriveFile | null>(loadDriveFile())
  const driveBaseRef = useRef<string | null>(loadDriveBase())
  const pendingDriveDoc = useRef<MoneyDocument | null>(null)
  const conflictRef = useRef(false)
  const saveGen = useRef(0)
  const connectGen = useRef(0)
  const skipNextUpload = useRef(false)
  const updatedAtRef = useRef("")
  const pullFromDriveRef = useRef<(options?: { manual?: boolean; retrySignIn?: boolean }) => Promise<void>>(async () => undefined)

  function uiDocument(updatedAt = updatedAtRef.current): MoneyDocument {
    return moneyDocumentFromState({
      categories,
      entries,
      debts,
      loans,
      layout,
      updatedAt,
    })
  }

  function currentDocument(): MoneyDocument {
    return moneyDocumentFromState({
      categories: loadCategories(),
      entries: loadEntries(),
      debts: loadDebts(),
      loans: loadLoans(),
      layout: loadLayout(),
      updatedAt: updatedAtRef.current,
    })
  }

  useEffect(() => {
    sourceRef.current = source
  }, [source])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "light" ? "#f6f8fa" : "#24292F")
    rememberTheme(theme)
  }, [theme])

  useEffect(() => {
    try {
      localStorage.setItem(PANE_KEY, pane)
    } catch {
      /* Storage can be blocked in a private window. */
    }
  }, [pane])

  useEffect(() => {
    try {
      localStorage.setItem(SIDE_KEY, side)
    } catch {
      /* Storage can be blocked in a private window. */
    }
  }, [side])

  useEffect(() => {
    saveCategories(categories)
  }, [categories])

  // Drop spending that no longer belongs to a category (manual deletes / clean slate).
  useEffect(() => {
    const ids = new Set(categories.map((category) => category.id))
    setEntries((current) => {
      const next = current.filter((entry) => ids.has(entry.categoryId))
      return next.length === current.length ? current : next
    })
  }, [categories])

  useEffect(() => {
    saveEntries(entries)
  }, [entries])

  useEffect(() => {
    saveDebts(debts)
  }, [debts])

  useEffect(() => {
    saveLoans(loans)
  }, [loans])

  useEffect(() => {
    saveLayout(layout)
  }, [layout])

  function applyDocument(doc: MoneyDocument) {
    skipNextUpload.current = true
    updatedAtRef.current = doc.updatedAt ?? ""
    setCategories(doc.categories)
    setEntries(doc.entries)
    setDebts(doc.debts)
    setLoans(doc.loans)
    setLayout(normalizeColumnLayout(doc.layout))
  }

  function applyDriveSync(sync: DriveSync, browserDoc: MoneyDocument) {
    driveFileRef.current = sync.link
    setDriveFileName(sync.link.name)
    if (sync.kind === "opened") {
      driveBaseRef.current = sync.base
      conflictRef.current = false
      pendingDriveDoc.current = null
      setDriveBanner(null)
      applyDocument(sync.document)
      saveDriveSynced(sync.document, sync.link, sync.base)
      return
    }
    if (sync.kind === "in-sync") {
      driveBaseRef.current = sync.base
      conflictRef.current = false
      pendingDriveDoc.current = null
      setDriveBanner(null)
      updatedAtRef.current = browserDoc.updatedAt ?? updatedAtRef.current
      saveDriveSynced(browserDoc, sync.link, sync.base)
      return
    }
    conflictRef.current = true
    pendingDriveDoc.current = sync.document
    saveDriveFile(sync.link)
    setDriveBanner({ kind: "conflict", message: "This browser and Google Drive both have changes." })
  }

  async function pullFromDrive(options?: { manual?: boolean; retrySignIn?: boolean }) {
    const manual = options?.manual ?? false
    const retrySignIn = options?.retrySignIn ?? false
    // Same gate as My List: one sync at a time; skip auto pulls during a conflict.
    if (refreshingRef.current || connectingDrive || (conflictRef.current && !manual)) return
    refreshingRef.current = true
    setRefreshing(true)
    const startedAt = performance.now()
    try {
      if (sourceRef.current === "drive") {
        const token = await ensureDriveToken(retrySignIn)
        if (!token || sourceRef.current !== "drive") {
          if (!token && retrySignIn && !hasDriveSession()) {
            setDriveBanner({ kind: "signin", message: "Sign in to Google Drive to update this budget." })
          }
          return
        }
        const doc = currentDocument()
        const familySync = familyRef.current.sync({ loud: manual })
        try {
          const sync = await openDriveMoney(token, doc, driveFileRef.current, driveBaseRef.current)
          if (sourceRef.current !== "drive" || (conflictRef.current && !manual)) return
          applyDriveSync(sync, doc)
        } finally {
          await familySync
        }
        return
      }
      // Browser-only: still refresh from local storage so the control never feels dead.
      if (manual) applyDocument(currentDocument())
    } catch (error) {
      if (driveNeedsSignIn(error)) {
        if (!hasDriveSession()) {
          clearDriveToken()
          if (retrySignIn || manual) setDriveBanner({ kind: "signin", message: "Sign in to Google Drive to update this budget." })
        } else if (manual) {
          setDriveBanner({ kind: "signin", message: "Sign in to Google Drive to update this budget." })
        }
      } else if ((manual || retrySignIn) && (currentDriveToken() || hasDriveSession())) {
        setDriveBanner({ kind: "error", message: driveErrorMessage(error, "Could not update from Google Drive.") })
      }
    } finally {
      // Keep the busy state visible long enough that taps feel acknowledged on phones.
      const minMs = manual ? 480 : 320
      const wait = Math.max(0, minMs - (performance.now() - startedAt))
      if (wait > 0) await new Promise<void>((resolve) => window.setTimeout(resolve, wait))
      refreshingRef.current = false
      setRefreshing(false)
    }
  }
  pullFromDriveRef.current = pullFromDrive

  useEffect(() => {
    void claimDriveSessionFromUrl()
    if (driveConfigured()) void loadGoogleIdentity().catch(() => undefined)
    if (loadSource() !== "drive") return
    const gen = ++connectGen.current
    void (async () => {
      const token = await ensureDriveToken(true)
      if (connectGen.current !== gen || sourceRef.current !== "drive") return
      if (!token) {
        if (!hasDriveSession()) {
          setDriveBanner({ kind: "signin", message: "Sign in to Google Drive to update this budget." })
        }
        return
      }
      void familyRef.current.sync()
      try {
        const doc = currentDocument()
        const sync = await openDriveMoney(token, doc, driveFileRef.current, driveBaseRef.current)
        if (connectGen.current !== gen || sourceRef.current !== "drive") return
        applyDriveSync(sync, doc)
      } catch (error) {
        if (driveNeedsSignIn(error)) {
          if (!hasDriveSession()) {
            clearDriveToken()
            setDriveBanner({ kind: "signin", message: "Sign in to Google Drive to update this budget." })
          }
        }
      }
    })()
  }, [])

  useEffect(() => {
    if (source !== "drive") return
    let focusTimer = 0
    const softRefresh = () => {
      if (document.visibilityState !== "visible") return
      void pullFromDriveRef.current({ retrySignIn: !driveTokenFresh() })
    }
    const wakeRefresh = () => {
      if (document.visibilityState !== "visible") return
      void pullFromDriveRef.current({ retrySignIn: true })
    }
    const onFocus = () => {
      window.clearTimeout(focusTimer)
      focusTimer = window.setTimeout(wakeRefresh, 50)
    }
    const timer = window.setInterval(softRefresh, REFRESH_EVERY_MS)
    document.addEventListener("visibilitychange", wakeRefresh)
    window.addEventListener("pageshow", wakeRefresh)
    window.addEventListener("focus", onFocus)
    return () => {
      window.clearInterval(timer)
      window.clearTimeout(focusTimer)
      document.removeEventListener("visibilitychange", wakeRefresh)
      window.removeEventListener("pageshow", wakeRefresh)
      window.removeEventListener("focus", onFocus)
    }
  }, [source])

  useEffect(() => {
    if (source !== "drive") return
    if (skipNextUpload.current) {
      skipNextUpload.current = false
      return
    }
    if (conflictRef.current) return
    const gen = ++saveGen.current
    const timer = window.setTimeout(() => {
      void (async () => {
        const link = driveFileRef.current
        if (!link || sourceRef.current !== "drive") return
        const token = await driveTokenForSave()
        if (!token || saveGen.current !== gen || sourceRef.current !== "drive") {
          if (!token && !hasDriveSession()) {
            setDriveBanner({ kind: "signin", message: "Sign in to Google Drive to save changes." })
          }
          return
        }
        const doc = uiDocument()
        try {
          const committed = await commitDriveMoney(token, link, doc, driveBaseRef.current)
          if (saveGen.current !== gen || sourceRef.current !== "drive") return
          driveBaseRef.current = committed.base
          updatedAtRef.current = committed.document.updatedAt
          const localComparable = serializeMoney({ ...doc, updatedAt: "" })
          const mergedComparable = serializeMoney({ ...committed.document, updatedAt: "" })
          if (localComparable !== mergedComparable) applyDocument(committed.document)
          saveDriveSynced(committed.document, link, committed.base)
          setDriveBanner(null)
        } catch (error) {
          if (driveNeedsSignIn(error)) {
            if (!hasDriveSession()) clearDriveToken()
            setDriveBanner({ kind: "signin", message: "Sign in to Google Drive to save changes." })
          } else {
            setDriveBanner({ kind: "error", message: driveErrorMessage(error, "Could not save to Google Drive.") })
          }
        }
      })()
    }, 700)
    return () => window.clearTimeout(timer)
  }, [categories, entries, debts, loans, layout, source])

  async function connectDrive() {
    if (!driveConfigured()) {
      setDriveNote("Google Drive is not configured for this build.")
      return
    }
    setConnectingDrive(true)
    setDriveNote("")
    setDriveConnectChoice(null)
    const gen = ++connectGen.current
    try {
      const token = await requestDriveToken("select_account")
      if (connectGen.current !== gen) return
      const localDoc = uiDocument()
      if (moneyHasData(localDoc)) {
        // Ask before uploading or wiping whatever is already in this browser.
        setConnectingDrive(false)
        setDriveConnectChoice({ token, gen })
        return
      }
      await finishDriveConnect(token, emptyMoneyDocument(), gen)
    } catch (error) {
      if (!driveSignInCancelled(error)) {
        setDriveNote(driveErrorMessage(error, "Could not connect Google Drive."))
      }
      setConnectingDrive(false)
    }
  }

  async function finishDriveConnect(token: string, doc: MoneyDocument, gen: number) {
    setConnectingDrive(true)
    setDriveConnectChoice(null)
    try {
      if (connectGen.current !== gen) return
      const sync = await openDriveMoney(token, doc, null, null)
      if (connectGen.current !== gen) return
      sourceRef.current = "drive"
      setSource("drive")
      saveSource("drive")
      applyDriveSync(sync, doc)
      if (sync.kind === "in-sync" && !moneyHasData(doc)) applyDocument(doc)
      familyRef.current.accountChanged()
      // Someone who came from an invite still has to join, and that lives in Settings.
      if (!familyRef.current.invite) setSettingsOpen(false)
    } catch (error) {
      if (!driveSignInCancelled(error)) {
        setDriveNote(driveErrorMessage(error, "Could not connect Google Drive."))
      }
    } finally {
      if (connectGen.current === gen) setConnectingDrive(false)
    }
  }

  function chooseBrowser() {
    connectGen.current += 1
    sourceRef.current = "browser"
    setSource("browser")
    saveSource("browser")
    conflictRef.current = false
    pendingDriveDoc.current = null
    setDriveBanner(null)
    setDriveNote("")
  }

  async function signOutDrive() {
    if (!leaveUnsaved.current && !(await family.flush())) {
      leaveUnsaved.current = true
      setDriveNote("Some Family changes are not in Drive yet. Tap Sign out again to leave without them.")
      return
    }
    leaveUnsaved.current = false
    family.signOut()
    connectGen.current += 1
    clearDriveToken()
    driveFileRef.current = null
    driveBaseRef.current = null
    saveDriveFile(null)
    saveDriveBase(null)
    chooseBrowser()
    setDriveFileName(null)
  }

  async function keepLocalConflict() {
    const link = driveFileRef.current
    if (!link) return
    try {
      const token = await driveTokenForSave()
      if (!token) throw new Error("auth")
      const doc = uiDocument()
      const committed = await commitDriveMoney(token, link, doc, driveBaseRef.current)
      saveGen.current += 1
      driveBaseRef.current = committed.base
      updatedAtRef.current = committed.document.updatedAt
      conflictRef.current = false
      pendingDriveDoc.current = null
      applyDocument(committed.document)
      saveDriveSynced(committed.document, link, committed.base)
      setDriveBanner(null)
    } catch (error) {
      setDriveBanner({ kind: "error", message: driveErrorMessage(error, "Could not keep the browser copy.") })
    }
  }

  function useDriveConflict() {
    const pending = pendingDriveDoc.current
    const link = driveFileRef.current
    if (!pending || !link) return
    const base = serializeMoney(pending)
    saveGen.current += 1
    driveBaseRef.current = base
    conflictRef.current = false
    pendingDriveDoc.current = null
    applyDocument(pending)
    saveDriveSynced(pending, link, base)
    setDriveBanner(null)
  }

  function choosePane(next: Pane) {
    if (next === "history") {
      setHistoryJump(null)
      setHistoryBackTick((tick) => tick + 1)
    }
    setPane(next)
    setBudgetSettingsOpen(false)
    setEntriesOpen(false)
    setPartyPanel("list")
    setAddingParty(false)
    if (next === "debts" || next === "loans") setSide(next)
  }

  function chooseSide(next: SidePane) {
    setSide(next)
    setPane(next)
    setPartyPanel("list")
    setAddingParty(false)
    setPaymentPartyId(null)
  }

  // Two budgets need more room than one, so they keep their own width, on this device only.
  const duo = family.linked

  function startResize(event: ReactPointerEvent<HTMLDivElement>) {
    const columns = columnsRef.current
    if (!columns) return
    event.preventDefault()
    const originX = event.clientX
    const main = columns.querySelector(".pane-main")
    const originBudget = main ? main.getBoundingClientRect().width : layout.budget
    let next = layout
    let nextDuo = duoWidth
    setDragging(true)
    document.body.style.cursor = "col-resize"
    document.body.style.userSelect = "none"
    const move = (ev: PointerEvent) => {
      const total = columns.getBoundingClientRect().width
      const maxMain = Math.max(280, total - SIDE_MIN)
      const budget = Math.min(maxMain, clampColumnWidth(originBudget + ev.clientX - originX, Math.min(maxMain, 1600)))
      if (duo) {
        nextDuo = budget
        setDuoWidth(budget)
        return
      }
      next = normalizeColumnLayout({ budget, history: layout.history })
      setLayout(next)
    }
    const stop = () => {
      setDragging(false)
      document.body.style.cursor = ""
      document.body.style.userSelect = ""
      if (duo) {
        if (nextDuo !== null) saveDuoWidth(nextDuo)
      } else {
        setLayout(next)
        saveLayout(next)
      }
      document.removeEventListener("pointermove", move)
      document.removeEventListener("pointerup", stop)
    }
    document.addEventListener("pointermove", move)
    document.addEventListener("pointerup", stop)
  }

  const groups: BudgetGroup[] = [{ id: "personal", categories, entries }]
  if (family.linked) groups.push({ id: "family", categories: family.categories, entries: family.entries })
  const familyIds = useMemo(() => new Set(family.categories.map((category) => category.id)), [family.categories])
  const allCategories = useMemo(() => [...categories, ...family.categories], [categories, family.categories])
  const allEntries = useMemo(() => [...entries, ...family.entries], [entries, family.entries])
  const author = family.me ? { by: family.me } : {}

  function budgetOf(categoryId: string): BudgetId {
    return familyIds.has(categoryId) ? "family" : "personal"
  }

  function changeCategories(budget: BudgetId, change: (current: Category[]) => Category[]) {
    if (budget === "family") family.setCategories(change)
    else setCategories(change)
  }

  function changeEntries(budget: BudgetId, change: (current: Entry[]) => Entry[]) {
    if (budget === "family") family.setEntries(change)
    else setEntries(change)
  }

  function removeEntry(id: string) {
    const entry = allEntries.find((item) => item.id === id)
    if (entry) changeEntries(budgetOf(entry.categoryId), (current) => current.filter((item) => item.id !== id))
  }

  function updateEntry(next: Entry) {
    const before = allEntries.find((item) => item.id === next.id)
    if (!before) return
    const from = budgetOf(before.categoryId)
    const to = budgetOf(next.categoryId)
    if (from === to) {
      changeEntries(to, (current) => current.map((item) => (item.id === next.id ? next : item)))
      return
    }
    changeEntries(to, (current) => [movedEntry(next, to, next.categoryId), ...current])
    changeEntries(from, (current) => current.filter((item) => item.id !== next.id))
  }

  /** New ids on every move: the demo categories share ids between people. */
  function movedEntry(entry: Entry, to: BudgetId, categoryId: string): Entry {
    const { id: _id, by, ...rest } = entry
    return { ...rest, id: newId(), categoryId, ...(to === "family" ? (by ? { by } : author) : {}) }
  }

  function moveCategory(id: string, from: BudgetId) {
    const group = groups.find((item) => item.id === from)
    const category = group?.categories.find((item) => item.id === id)
    if (!group || !category) return
    const to: BudgetId = from === "family" ? "personal" : "family"
    const categoryId = newId()
    const moved = group.entries
      .filter((entry) => entry.categoryId === id)
      .map((entry) => movedEntry(entry, to, categoryId))
    const { name, limit, color, temporary, archived } = category
    changeCategories(to, (current) => [...current, { id: categoryId, name, limit, color, temporary, archived }])
    changeEntries(to, (current) => [...moved, ...current])
    removeCategory(from, id)
  }

  function removeCategory(budget: BudgetId, id: string) {
    changeEntries(budget, (current) => current.filter((item) => item.categoryId !== id))
    changeCategories(budget, (current) => current.filter((item) => item.id !== id))
  }

  function archiveCategory(budget: BudgetId, id: string) {
    changeCategories(budget, (current) => current.map((item) => (item.id === id ? { ...item, archived: true } : item)))
  }

  const spendCategory = allCategories.find((category) => category.id === spendCategoryId) ?? null
  const sideParties = side === "debts" ? debts : loans
  const setSideParties = side === "debts" ? setDebts : setLoans
  const paymentParty = sideParties.find((party) => party.id === paymentPartyId) ?? null
  const mainPane: "budget" | "history" = pane === "history" ? "history" : "budget"

  return (
    <div className="app" data-pane={pane} data-main={mainPane} aria-busy={refreshing || undefined}>
      <header className="toolbar">
        <Logo />
        <span className="name">My Money</span>
        <span className="vdiv" />
        <span className="toolbar-date long">{toolbarDate}</span>
        <span className="toolbar-date short">{formatMonthDay(today)}</span>
        <div className="toolbar-actions">
          <button
            type="button"
            className={["menu-btn icon-btn", refreshing ? "busy" : ""].filter(Boolean).join(" ")}
            aria-label="Refresh"
            aria-busy={refreshing}
            disabled={refreshing}
            onClick={() => void pullFromDrive({ manual: true, retrySignIn: true })}
          >
            <RefreshIcon />
          </button>
          <button
            type="button"
            className="menu-btn icon-btn"
            aria-label="Settings"
            onClick={() => {
              setBudgetSettingsOpen(false)
              setEntriesOpen(false)
              setPartyPanel("list")
              setSettingsOpen(true)
            }}
          >
            <SettingsIcon />
          </button>
        </div>
      </header>

      <div className="segment phone-segment" role="tablist" aria-label="Sections">
        {panes.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={pane === id}
            className={pane === id ? "seg on" : "seg"}
            onClick={() => choosePane(id)}
          >
            {paneLabel[id]}
          </button>
        ))}
      </div>

      <div
        className="columns"
        ref={columnsRef}
        style={{ "--budget-width": !duo ? `${layout.budget}px` : duoWidth ? `${duoWidth}px` : "64%" } as CSSProperties}
      >
        <div className="pane pane-main">
          <div className="segment main-segment" role="tablist" aria-label="Budget and history">
            <button
              type="button"
              role="tab"
              aria-selected={mainPane === "budget"}
              className={mainPane === "budget" ? "seg on" : "seg"}
              onClick={() => choosePane("budget")}
            >
              Budget
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mainPane === "history"}
              className={mainPane === "history" ? "seg on" : "seg"}
              onClick={() => choosePane("history")}
            >
              History
            </button>
          </div>
          <BudgetPane
            monthLabel={monthLabel}
            groups={groups}
            onOpenEntries={() => {
              setBudgetSettingsOpen(false)
              setEntriesOpen(true)
            }}
            onOpenSettings={() => {
              setEntriesOpen(false)
              setBudgetSettingsOpen(true)
            }}
            onPickCategory={(id) => setSpendCategoryId(id)}
            onOpenHistory={(id) => {
              setHistoryJump((current) => ({
                month: monthPrefix(),
                categoryId: id,
                tick: (current?.tick ?? 0) + 1,
              }))
              setPane("history")
              setBudgetSettingsOpen(false)
              setEntriesOpen(false)
            }}
          />
          <HistoryPane
            groups={groups}
            myEmail={family.me?.email ?? null}
            backTick={historyBackTick}
            jump={historyJump}
            onReturnToBudget={() => {
              setHistoryJump(null)
              setPane("budget")
            }}
            onRemove={removeEntry}
          />
        </div>

        <div
          className={dragging ? "splitter dragging" : "splitter"}
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize columns"
          onPointerDown={startResize}
        />

        <section className="pane pane-side">
          <div className="segment side-segment" role="tablist" aria-label="Debts and loans">
            {sidePanes.map((id) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={side === id}
                className={side === id ? "seg on" : "seg"}
                onClick={() => chooseSide(id)}
              >
                {paneLabel[id]}
              </button>
            ))}
          </div>
          <div className="pane-scroll">
            <PartyPane
              kind={side}
              parties={sideParties}
              panel={partyPanel}
              onPanel={setPartyPanel}
              onChange={setSideParties}
              onAddPayment={(id) => setPaymentPartyId(id)}
            />
          </div>
          {partyPanel === "list" && (
            <button
              type="button"
              className="fab"
              aria-label={side === "debts" ? "Add debt" : "Add loan"}
              onClick={() => setAddingParty(true)}
            >
              <PlusIcon />
            </button>
          )}
        </section>
      </div>

      {spendCategory && (
        <SpendSheet
          category={spendCategory}
          budget={family.linked ? budgetLabel[budgetOf(spendCategory.id)] : null}
          onClose={() => setSpendCategoryId(null)}
          onSave={(amount, note) => {
            const budget = budgetOf(spendCategory.id)
            changeEntries(budget, (current) => [
              {
                id: newId(),
                categoryId: spendCategory.id,
                amount,
                date: today,
                note,
                ...(budget === "family" ? author : {}),
              },
              ...current,
            ])
            setSpendCategoryId(null)
          }}
          onArchive={
            spendCategory.temporary
              ? () => {
                  archiveCategory(budgetOf(spendCategory.id), spendCategory.id)
                  setSpendCategoryId(null)
                }
              : undefined
          }
        />
      )}

      {addingParty && (
        <PartySheet
          kind={side}
          onClose={() => setAddingParty(false)}
          onSave={(party) => {
            setSideParties([...sideParties, party])
            setAddingParty(false)
          }}
          suggestedColor={nextPartyColor(sideParties)}
        />
      )}

      {paymentParty && (
        <PaymentSheet
          kind={side}
          party={paymentParty}
          onClose={() => setPaymentPartyId(null)}
          onSave={(payment) => {
            setSideParties((current) =>
              current.map((item) => (item.id === paymentParty.id ? applyPartyPayment(item, payment) : item)),
            )
            setPaymentPartyId(null)
          }}
        />
      )}

      {entriesOpen && (
        <EntriesRegister
          monthLabel={monthLabel}
          categories={allCategories}
          entries={allEntries}
          familyIds={familyIds}
          myEmail={family.me?.email ?? null}
          onUpdate={updateEntry}
          onRemove={removeEntry}
          onClose={() => setEntriesOpen(false)}
        />
      )}

      {budgetSettingsOpen && (
        <BudgetSettings
          groups={groups}
          onChange={(budget, next) => changeCategories(budget, () => next)}
          onRemove={removeCategory}
          onArchive={archiveCategory}
          onMove={moveCategory}
          onClose={() => setBudgetSettingsOpen(false)}
        />
      )}

      {driveBanner && source === "drive" && (
        <div className={`drive-banner ${driveBanner.kind}`} role="status">
          <p>{driveBanner.message}</p>
          <div className="drive-banner-actions">
            {driveBanner.kind === "conflict" && (
              <>
                <button type="button" className="menu-btn" onClick={() => void keepLocalConflict()}>Keep browser</button>
                <button type="button" className="save-btn" onClick={useDriveConflict}>Use Drive</button>
              </>
            )}
            {driveBanner.kind === "signin" && (
              <button type="button" className="save-btn" onClick={() => void connectDrive()}>Sign in</button>
            )}
            {driveBanner.kind === "error" && (
              <button type="button" className="menu-btn" onClick={() => void pullFromDrive({ manual: true, retrySignIn: true })}>Try again</button>
            )}
          </div>
        </div>
      )}

      {family.error && !driveBanner && (
        <div className="drive-banner error" role="status">
          <p>{family.error}</p>
          <div className="drive-banner-actions">
            <button type="button" className="menu-btn" onClick={() => void pullFromDrive({ manual: true, retrySignIn: true })}>Try again</button>
          </div>
        </div>
      )}

      {settingsOpen && (
        <Settings
          theme={theme}
          onTheme={setTheme}
          source={source}
          driveDetail={driveFileName ? driveFileName : "Connected"}
          driveNote={driveNote}
          connecting={connectingDrive}
          onChooseBrowser={chooseBrowser}
          onConnectDrive={() => void connectDrive()}
          onSignOut={() => void signOutDrive()}
          family={family}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {driveConnectChoice && (
        <DriveConnectChoice
          onCancel={() => {
            connectGen.current += 1
            setDriveConnectChoice(null)
            setConnectingDrive(false)
          }}
          onFresh={() =>
            void finishDriveConnect(driveConnectChoice.token, emptyMoneyDocument(), driveConnectChoice.gen)
          }
          onUseLocal={() =>
            void finishDriveConnect(
              driveConnectChoice.token,
              uiDocument(),
              driveConnectChoice.gen,
            )
          }
        />
      )}

      {refreshing && (
        <div
          className="refresh-lock"
          aria-hidden="true"
          onPointerDown={(event) => {
            event.preventDefault()
            event.stopPropagation()
          }}
          onClick={(event) => {
            event.preventDefault()
            event.stopPropagation()
          }}
        />
      )}
    </div>
  )
}

/** All, Personal or Family. Only worth showing once there is a second budget. */
function BudgetFilter({ value, onChange }: { value: BudgetId | null; onChange: (value: BudgetId | null) => void }) {
  return (
    <div className="segment budget-filter" role="tablist" aria-label="Budget filter">
      {([null, "personal", "family"] as const).map((id) => (
        <button
          key={id ?? "all"}
          type="button"
          role="tab"
          aria-selected={value === id}
          className={value === id ? "seg on" : "seg"}
          onClick={() => onChange(id)}
        >
          {id ? budgetLabel[id] : "All"}
        </button>
      ))}
    </div>
  )
}

function HistoryPane({
  groups,
  myEmail,
  backTick,
  jump,
  onReturnToBudget,
  onRemove,
}: {
  groups: BudgetGroup[]
  myEmail: string | null
  backTick: number
  jump: { month: string; categoryId: string; tick: number } | null
  onReturnToBudget: () => void
  onRemove: (id: string) => void
}) {
  const [chosenBudget, setBudget] = useState<BudgetId | null>(null)
  const budget = groups.length > 1 ? chosenBudget : null
  const shown = budget ? groups.filter((group) => group.id === budget) : groups
  const categories = shown.flatMap((group) => group.categories)
  const entries = shown.flatMap((group) => group.entries)
  const years = yearsWithEntries(entries)
  const fallbackYear = String(new Date().getFullYear())
  const [year, setYear] = useState(() => years[0] ?? fallbackYear)
  const [openMonth, setOpenMonth] = useState<string | null>(null)
  const [focusCategoryId, setFocusCategoryId] = useState<string | null>(null)
  const [fromBudget, setFromBudget] = useState(false)

  useEffect(() => {
    if (openMonth) return
    if (years.length === 0) return
    if (!years.includes(year)) setYear(years[0])
  }, [years.join(), year, openMonth])

  useEffect(() => {
    if (backTick === 0) return
    setOpenMonth(null)
    setFocusCategoryId(null)
    setFromBudget(false)
  }, [backTick])

  useEffect(() => {
    if (!jump) return
    setYear(jump.month.slice(0, 4))
    setOpenMonth(jump.month)
    setFocusCategoryId(jump.categoryId)
    setBudget(groups.find((group) => group.categories.some((category) => category.id === jump.categoryId))?.id ?? null)
    setFromBudget(true)
  }, [jump])

  const filter =
    groups.length > 1 ? (
      <BudgetFilter
        value={budget}
        onChange={(next) => {
          setBudget(next)
          setFocusCategoryId(null)
        }}
      />
    ) : null

  const temps = categories.filter((category) => category.temporary)
  const yearEntries = entries.filter((entry) => entry.date.startsWith(year))
  const yearSpent = totalSpent(yearEntries)
  const monthlyBudget = totalLimit(monthlyCategories(categories))
  const yearBudget = monthlyBudget * 12
  const monthsWithSpend = monthsInYear(year).filter((prefix) =>
    yearEntries.some((entry) => entry.date.startsWith(prefix)),
  ).length
  const realMonthlyAvg = monthsWithSpend > 0 ? Math.round(yearSpent / monthsWithSpend) : 0
  const monthRows = monthsInYear(year).map((prefix) => {
    const monthEntries = yearEntries.filter((entry) => entry.date.startsWith(prefix))
    const spent = totalSpent(monthEntries)
    const temp = totalSpent(entriesForCategories(monthEntries, temps))
    const scale = Math.max(spent, monthlyBudget, 1)
    const segments = categories
      .map((category) => {
        const value = spentByCategory(monthEntries, category.id)
        return {
          id: category.id,
          color: category.color,
          value,
          pct: Math.round((value / scale) * 1000) / 10,
        }
      })
      .filter((segment) => segment.value > 0)
      .sort((a, b) => b.value - a.value)
    return {
      prefix,
      spent,
      temp,
      budget: monthlyBudget,
      over: monthlyBudget > 0 && spent > monthlyBudget,
      remainingPct: monthlyBudget > spent ? Math.round(((monthlyBudget - spent) / scale) * 1000) / 10 : 0,
      segments,
    }
  })

  const yearIndex = years.indexOf(year)
  const canPrev = yearIndex >= 0 && yearIndex < years.length - 1
  const canNext = yearIndex > 0

  if (openMonth) {
    return (
      <HistoryMonthDetail
        key={`${openMonth}:${budget ?? "all"}:${focusCategoryId ?? "all"}:${fromBudget ? "budget" : "history"}`}
        filter={filter}
        myEmail={myEmail}
        month={openMonth}
        categories={categories}
        entries={entries}
        initialCategoryId={focusCategoryId}
        backLabel={fromBudget ? "Budget" : "History"}
        onBack={() => {
          if (fromBudget) {
            setOpenMonth(null)
            setFocusCategoryId(null)
            setFromBudget(false)
            onReturnToBudget()
            return
          }
          setOpenMonth(null)
          setFocusCategoryId(null)
        }}
        onRemove={onRemove}
      />
    )
  }

  return (
    <section className="pane pane-history">
      <div className="pane-scroll">
        <div className="pane-toolbar">
          <div>
            <p className="eyebrow">Longer view</p>
            <h1>History</h1>
          </div>
          <div className="history-year-nav" role="group" aria-label="Year">
            <button
              type="button"
              className="icon-btn"
              aria-label="Previous year"
              disabled={!canPrev}
              onClick={() => canPrev && setYear(years[yearIndex + 1])}
            >
              ‹
            </button>
            <strong className="history-year">{year}</strong>
            <button
              type="button"
              className="icon-btn"
              aria-label="Next year"
              disabled={!canNext}
              onClick={() => canNext && setYear(years[yearIndex - 1])}
            >
              ›
            </button>
          </div>
        </div>

        {filter}

        <div className="history-year-stats duo">
          <div className="history-stat">
            <span>Year</span>
            <strong>
              {yearBudget > 0 ? (
                <>
                  <span className={yearSpent > yearBudget ? "cmp-actual over" : "cmp-actual"}>{formatMoney(yearSpent)}</span>
                  <span className="cmp-sep"> / </span>
                  <span className="cmp-budget">{formatMoney(yearBudget)}</span>
                </>
              ) : (
                formatMoney(yearSpent)
              )}
            </strong>
          </div>
          <div className="history-stat">
            <span>Monthly avg</span>
            <strong>
              {monthsWithSpend > 0 ? (
                monthlyBudget > 0 ? (
                  <>
                    <span className={realMonthlyAvg > monthlyBudget ? "cmp-actual over" : "cmp-actual"}>
                      {formatMoney(realMonthlyAvg)}
                    </span>
                    <span className="cmp-sep"> / </span>
                    <span className="cmp-budget">{formatMoney(monthlyBudget)}</span>
                  </>
                ) : (
                  formatMoney(realMonthlyAvg)
                )
              ) : (
                "—"
              )}
            </strong>
          </div>
        </div>

        <p className="lede">Tap a month to see every expense. Temps only break down inside each month.</p>

        {yearEntries.length === 0 ? (
          <div className="empty">
            <p>No spending in {year} yet.</p>
            <p className="hint">Log Budget spending, then the year fills in.</p>
          </div>
        ) : (
          <ul className="history-month-list">
            {monthRows
              .filter((row) => row.spent > 0)
              .reverse()
              .map((row) => (
                <li key={row.prefix}>
                  <button type="button" className="history-month-row" onClick={() => setOpenMonth(row.prefix)}>
                    <span className="history-month-top">
                      <span className="history-month-label">
                        <strong>{shortMonthLabel(row.prefix)}</strong>
                        {row.temp > 0 ? <span className="soft">Temp {formatMoney(row.temp)}</span> : null}
                      </span>
                      <span className="amt">
                        {row.budget > 0 ? (
                          <>
                            <span className={row.over ? "cmp-actual over" : "cmp-actual"}>{formatMoney(row.spent)}</span>
                            <span className="cmp-sep"> / </span>
                            <span className="cmp-budget">{formatMoney(row.budget)}</span>
                          </>
                        ) : (
                          formatMoney(row.spent)
                        )}
                      </span>
                    </span>
                    <span className="history-month-bar" aria-hidden="true">
                      {row.segments.map((segment) => (
                        <i
                          key={segment.id}
                          className="bar-fill"
                          style={{ width: `${Math.max(segment.pct, segment.value > 0 ? 2 : 0)}%`, background: segment.color }}
                        />
                      ))}
                      {row.remainingPct > 0 ? <i className="bar-remain" style={{ width: `${row.remainingPct}%` }} /> : null}
                    </span>
                  </button>
                </li>
              ))}
          </ul>
        )}
      </div>
    </section>
  )
}

function HistoryMonthDetail({
  month,
  filter,
  myEmail,
  categories,
  entries,
  initialCategoryId = null,
  backLabel = "History",
  onBack,
  onRemove,
}: {
  month: string
  filter: ReactNode
  myEmail: string | null
  categories: Category[]
  entries: Entry[]
  initialCategoryId?: string | null
  backLabel?: string
  onBack: () => void
  onRemove: (id: string) => void
}) {
  const [categoryId, setCategoryId] = useState<string | null>(initialCategoryId)
  const [pendingRemove, setPendingRemove] = useState<Entry | null>(null)
  const monthEntries = useMemo(() => entriesInMonth(entries, month), [entries, month])
  const monthly = useMemo(() => categories.filter((category) => !category.temporary), [categories])
  const temps = useMemo(() => categories.filter((category) => category.temporary), [categories])
  const visibleChips = useMemo(() => {
    const usedIds = new Set(monthEntries.map((entry) => entry.categoryId))
    return categories.filter((category) => usedIds.has(category.id) || category.id === categoryId)
  }, [categories, monthEntries, categoryId])
  const byId = useMemo(() => new Map(categories.map((category) => [category.id, category])), [categories])
  const visible = useMemo(
    () => filterEntries(monthEntries, { categoryId, todayOnly: false }),
    [monthEntries, categoryId],
  )
  const groups = useMemo(() => groupEntriesByDate(visible), [visible])
  const spent = totalSpent(monthEntries)
  const normal = totalSpent(entriesForCategories(monthEntries, monthly))
  const temp = totalSpent(entriesForCategories(monthEntries, temps))
  const budget = totalLimit(monthlyCategories(categories))
  const overBudget = budget > 0 && spent > budget
  const left = Math.max(0, budget - spent)
  const over = overBudget ? spent - budget : 0
  const slices = useMemo(() => {
    return categories
      .map((category) => ({
        id: category.id,
        label: category.name,
        value: spentByCategory(monthEntries, category.id),
        color: category.color,
      }))
      .filter((slice) => slice.value > 0)
      .sort((a, b) => b.value - a.value)
  }, [categories, monthEntries])
  const pendingCategory = pendingRemove ? byId.get(pendingRemove.categoryId) : null

  return (
    <section className="pane pane-history">
      <div className="pane-scroll">
        <div className="pane-toolbar">
          <div>
            <p className="eyebrow">
              <button type="button" className="text-link" onClick={onBack}>
                {backLabel}
              </button>
              {" / "}
              {yearFromPrefix(month)}
            </p>
            <h1>{formatMonthPrefix(month)}</h1>
          </div>
        </div>

        {filter}

        <PieDash
          label={formatMonthPrefix(month)}
          slices={slices}
          stats={[
            moneyStat("Spent", spent),
            overBudget
              ? { label: "Over", value: moneyStat("Over", over).value, tone: "danger" }
              : { label: "Left", value: budget > 0 ? moneyStat("Left", left).value : "—" },
            { label: "Budget", value: budget > 0 ? moneyStat("Budget", budget).value : "—" },
          ]}
        />

        <div className="history-year-stats compact">
          <div className="history-stat">
            <span>Monthly</span>
            <strong>{formatMoney(normal)}</strong>
          </div>
          <div className="history-stat">
            <span>Temp</span>
            <strong>{formatMoney(temp)}</strong>
          </div>
          <div className="history-stat">
            <span>Entries</span>
            <strong>{String(visible.length)}</strong>
          </div>
        </div>

        <div className="filter-chips history-months" role="listbox" aria-label="Category filter">
          <button
            type="button"
            className={categoryId === null ? "filter-chip on" : "filter-chip"}
            onClick={() => setCategoryId(null)}
          >
            All
          </button>
          {visibleChips.map((category) => (
            <button
              key={category.id}
              type="button"
              className={categoryId === category.id ? "filter-chip on" : "filter-chip"}
              onClick={() => setCategoryId(category.id)}
            >
              <i className="chip-dot" style={{ background: category.color }} aria-hidden="true" />
              {category.name}
              {category.temporary ? " · Temp" : ""}
            </button>
          ))}
        </div>

        {groups.length === 0 ? (
          <div className="empty">
            <p>No spending matches these filters.</p>
          </div>
        ) : (
          <div className="entry-groups">
            {groups.map((group) => (
              <section key={group.date} className="entry-group">
                <div className="entry-group-head">
                  <span>{formatEntryDay(group.date)}</span>
                  <span className="soft">{formatMoney(group.total)}</span>
                </div>
                <ul className="entry-rows">
                  {group.entries.map((entry) => {
                    const category = byId.get(entry.categoryId)
                    return (
                      <li key={entry.id}>
                        <SwipeEntryRow
                          entry={entry}
                          category={category}
                          author={authorLabel(entry.by, myEmail)}
                          onDelete={() => setPendingRemove(entry)}
                        />
                      </li>
                    )
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>

      {pendingRemove && (
        <ConfirmDialog
          title="Remove this expense?"
          detail={`${formatMoney(pendingRemove.amount)}${
            pendingCategory ? ` · ${pendingCategory.name}` : ""
          }${pendingRemove.note ? ` · ${pendingRemove.note}` : ""} will be removed from ${formatMonthPrefix(month)}.`}
          confirmLabel="Remove"
          onCancel={() => setPendingRemove(null)}
          onConfirm={() => {
            onRemove(pendingRemove.id)
            setPendingRemove(null)
          }}
        />
      )}
    </section>
  )
}

function yearFromPrefix(prefix: string): string {
  return prefix.slice(0, 4)
}

function categoryBarPct(used: number, limit: number): { withinPct: number; overPct: number; over: boolean; overAmount: number } {
  const hasLimit = limit > 0
  const over = hasLimit && used > limit
  const overAmount = over ? used - limit : 0
  const withinPct = over
    ? Math.max(8, Math.round((limit / used) * 100))
    : hasLimit
      ? Math.min(100, Math.round((used / limit) * 100))
      : 0
  const overPct = over ? Math.max(0, 100 - withinPct) : 0
  return { withinPct, overPct, over, overAmount }
}

function categoryAmountLabel(used: number, limit: number, over: boolean, overAmount: number): string {
  if (limit <= 0) return formatMoney(used)
  if (over) return `${formatMoney(used)} / ${formatMoney(limit)} · ${formatMoney(overAmount)} over`
  return `${formatMoney(used)} / ${formatMoney(limit)}`
}

/** Amount just added to a category, shown briefly beside the total. Decreases show nothing. */
function useAddedAmount(used: number) {
  const previous = useRef(used)
  const [added, setAdded] = useState<{ id: number; amount: number } | null>(null)

  useEffect(() => {
    const amount = used - previous.current
    if (amount === 0) return
    previous.current = used
    setAdded((current) => (amount > 0 ? { id: (current?.id ?? 0) + 1, amount } : null))
  }, [used])

  return { added, clearAdded: () => setAdded(null) }
}

function BudgetPane({
  monthLabel,
  groups,
  onOpenEntries,
  onOpenSettings,
  onPickCategory,
  onOpenHistory,
}: {
  monthLabel: string
  groups: BudgetGroup[]
  onOpenEntries: () => void
  onOpenSettings: () => void
  onPickCategory: (id: string) => void
  onOpenHistory: (id: string) => void
}) {
  const [folded, setFolded] = useState<BudgetId[]>(storedFolded)

  function toggle(id: BudgetId) {
    const next = folded.includes(id) ? folded.filter((item) => item !== id) : [...folded, id]
    setFolded(next)
    try {
      localStorage.setItem(FOLDED_KEY, JSON.stringify(next))
    } catch {
      /* Storage can be blocked in a private window. */
    }
  }

  return (
    <section className="pane pane-budget">
      <div className="pane-scroll">
        <div className="pane-toolbar budget-toolbar">
          <h1>
            Budget <span className="budget-month">{monthLabel}</span>
          </h1>
          <div className="pane-actions">
            <button type="button" className="icon-btn" aria-label="Spending register" onClick={onOpenEntries}>
              <ListIcon />
            </button>
            <button type="button" className="icon-btn" aria-label="Budget settings" onClick={onOpenSettings}>
              <GearIcon />
            </button>
          </div>
        </div>

        <div className={groups.length > 1 ? "budget-groups duo" : "budget-groups"}>
          {groups.map((group) => (
            <BudgetSection
              key={group.id}
              group={group}
              open={!folded.includes(group.id)}
              onToggle={() => toggle(group.id)}
              onPickCategory={onPickCategory}
              onOpenHistory={onOpenHistory}
            />
          ))}
        </div>
      </div>
    </section>
  )
}

function storedDuoWidth(): number | null {
  try {
    const value = Number(localStorage.getItem(DUO_WIDTH_KEY))
    return value > 0 ? clampColumnWidth(value) : null
  } catch {
    return null
  }
}

function saveDuoWidth(width: number) {
  try {
    localStorage.setItem(DUO_WIDTH_KEY, String(width))
  } catch {
    /* Storage can be blocked in a private window. */
  }
}

function BudgetSection({
  group,
  open,
  onToggle,
  onPickCategory,
  onOpenHistory,
}: {
  group: BudgetGroup
  open: boolean
  onToggle: () => void
  onPickCategory: (id: string) => void
  onOpenHistory: (id: string) => void
}) {
  const monthly = monthlyCategories(group.categories)
  const active = [...monthly, ...temporaryCategories(group.categories)]
  const monthEntries = useMemo(() => entriesInMonth(group.entries), [group.entries])
  const bodyId = `budget-${group.id}`

  return (
    <section className="budget-section" aria-label={budgetLabel[group.id]}>
      {/* Temps are organizational, but their spend still counts against the monthly budget envelope. */}
      <BudgetHead
        name={budgetLabel[group.id]}
        shared={group.id === "family"}
        categories={active}
        entries={monthEntries}
        spent={spentInCategories(monthEntries, active)}
        limit={totalLimit(monthly)}
        open={open}
        controls={bodyId}
        onToggle={onToggle}
      />
      <div id={bodyId} hidden={!open}>
        {active.length === 0 ? (
          <div className="empty">
            <p>No categories yet.</p>
            <p className="hint">
              {group.id === "family"
                ? "Open Budget settings to add some or move them from Personal."
                : "Open Budget settings to add a few."}
            </p>
          </div>
        ) : (
          <ul className="category-list">
            {active.map((category) => (
              <CategorySpendCard
                key={category.id}
                category={category}
                used={spentByCategory(monthEntries, category.id)}
                onOpenHistory={() => onOpenHistory(category.id)}
                onPick={() => onPickCategory(category.id)}
              />
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}

function CategorySpendCard({
  category,
  used,
  onOpenHistory,
  onPick,
}: {
  category: Category
  used: number
  onOpenHistory: () => void
  onPick: () => void
}) {
  const { added, clearAdded } = useAddedAmount(used)
  const { withinPct, overPct, over, overAmount } = categoryBarPct(used, category.limit)
  const amountLabel = categoryAmountLabel(used, category.limit, over, overAmount)

  return (
    <li>
      <div
        className={`category-card${category.temporary ? " temp" : ""}${over ? " over" : ""}`}
        style={{ "--cat": category.color } as CSSProperties}
      >
        <button
          type="button"
          className="category-open"
          aria-label={`${category.name} history`}
          onClick={onOpenHistory}
        >
          <span className="marker" style={{ background: category.color }} aria-hidden="true" />
          <span className="category-body">
            <span className="category-main">
              <span className="cat">
                {category.name}
                {category.temporary ? <span className="temp-badge inline">Temp</span> : null}
              </span>
              <span className={`amt${over ? " over" : ""}`}>
                <span className="amt-value">
                  {added ? (
                    <span key={added.id} className="amt-added" aria-hidden="true" onAnimationEnd={clearAdded}>
                      +{formatMoney(added.amount)}
                    </span>
                  ) : null}
                  {amountLabel}
                </span>
              </span>
            </span>
            <span className={`bar${over ? " over" : ""}`} aria-hidden="true">
              <i className="bar-fill" style={{ width: `${withinPct}%` }} />
              <i className="bar-over" style={{ width: `${overPct}%` }} />
            </span>
          </span>
        </button>
        <button
          type="button"
          className="category-add"
          aria-label={`Log spending in ${category.name}`}
          onClick={onPick}
        >
          <span className="category-add-face" aria-hidden="true">
            <svg viewBox="0 0 16 16" width="20" height="20">
              <path d="M8 3.5 V12.5 M3.5 8 H12.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </span>
        </button>
      </div>
    </li>
  )
}

function PartyPane({
  kind,
  parties,
  panel,
  onPanel,
  onChange,
  onAddPayment,
}: {
  kind: "debts" | "loans"
  parties: Party[]
  panel: "list" | "archive" | "settings"
  onPanel: (panel: "list" | "archive" | "settings") => void
  onChange: (parties: Party[] | ((current: Party[]) => Party[])) => void
  onAddPayment: (id: string) => void
}) {
  const [pendingRemovePayment, setPendingRemovePayment] = useState<{ partyId: string; payment: PartyPayment } | null>(null)
  const [pendingArchive, setPendingArchive] = useState<{ party: Party; archive: boolean } | null>(null)
  const [pendingDeleteForever, setPendingDeleteForever] = useState<Party | null>(null)
  const active = sortPartiesByStarted(parties.filter((party) => !party.archived))
  const archived = sortPartiesByStarted(parties.filter((party) => party.archived))
  const visible = panel === "archive" ? archived : active
  const total = totalPartyAmount(parties)
  const title =
    panel === "archive" ? "Archive" : panel === "settings" ? (kind === "debts" ? "Debts settings" : "Loans settings") : kind === "debts" ? "Debts" : "Loans"
  const lede =
    panel === "archive"
      ? kind === "debts"
        ? "Settled debts stay here. History is kept."
        : "Settled loans stay here. History is kept."
      : panel === "settings"
        ? kind === "debts"
          ? "Edit active debts. Archive is separate."
          : "Edit active loans. Archive is separate."
        : kind === "debts"
          ? "Who you owe, and how much is left."
          : "Who owes you, and how much is left."
  const emptyLabel =
    panel === "archive" ? "Nothing archived yet." : kind === "debts" ? "No debts yet." : "No loans yet."
  const totalLabel = kind === "debts" ? "You owe" : "Owed to you"

  function patchParty(id: string, patch: Partial<Party>) {
    onChange((current) => current.map((party) => (party.id === id ? { ...party, ...patch } : party)))
  }

  function togglePanel(next: "archive" | "settings") {
    onPanel(panel === next ? "list" : next)
  }

  return (
    <div className="pane-body">
      <div className="pane-toolbar">
        <div className="pane-intro">
          <h1 className="phone-only-title">{title}</h1>
          <p className="lede">{lede}</p>
        </div>
        <div className="pane-actions">
          <button
            type="button"
            className={panel === "archive" ? "icon-btn on" : "icon-btn"}
            aria-label="Archive"
            aria-pressed={panel === "archive"}
            onClick={() => togglePanel("archive")}
          >
            <ArchiveIcon />
          </button>
          <button
            type="button"
            className={panel === "settings" ? "icon-btn on" : "icon-btn"}
            aria-label={`${kind === "debts" ? "Debts" : "Loans"} settings`}
            aria-pressed={panel === "settings"}
            onClick={() => togglePanel("settings")}
          >
            <GearIcon />
          </button>
        </div>
      </div>

      {panel === "settings" ? (
        <PartySettings
          kind={kind}
          parties={parties}
          onChange={onChange}
          onRemove={(id) => onChange((current) => current.filter((item) => item.id !== id))}
        />
      ) : (
        <>
          {panel === "list" && (
            <PieDash
              label={title}
              slices={active
                .filter((party) => party.amount > 0)
                .map((party) => ({ id: party.id, label: party.name, value: party.amount, color: party.color }))}
              stats={[
                moneyStat(totalLabel, total),
                { label: "People", value: String(active.length) },
              ]}
            />
          )}

          {visible.length === 0 ? (
            <div className="empty">
              <p>{emptyLabel}</p>
            </div>
          ) : (
            <ul className="category-list">
              {visible.map((party) => {
                const paymentCount = party.payments.length
                return (
                  <li key={party.id} className={party.expanded ? "party-item open" : "party-item"}>
                    <div className={`party-card${party.amount === 0 ? " settled" : ""}`}>
                      <button
                        type="button"
                        className="party-main"
                        onClick={() => patchParty(party.id, { expanded: !party.expanded })}
                        aria-expanded={party.expanded}
                      >
                        <span className="marker" style={{ background: party.color }} aria-hidden="true" />
                        <span className="category-body">
                          <span className="cat">
                            {party.name}
                            <span className="party-chev" aria-hidden="true">{party.expanded ? "▾" : "▸"}</span>
                          </span>
                          <span className="party-sub">
                            {[
                              party.started ? `Started ${formatMonthDayYear(party.started)}` : null,
                              paymentCount === 0
                                ? "No payments yet"
                                : `${paymentCount} ${paymentCount === 1 ? "payment" : "payments"}`,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        </span>
                      </button>
                      <span className="party-amt">{party.amount === 0 ? "Paid" : `${formatMoney(party.amount)} left`}</span>
                      {!party.archived && party.amount > 0 && (
                        <button
                          type="button"
                          className="party-pay-btn"
                          aria-label={`Add payment for ${party.name}`}
                          onClick={() => onAddPayment(party.id)}
                        >
                          <PlusIcon />
                        </button>
                      )}
                    </div>
                    {party.expanded && (
                      <div className="party-payments">
                        {party.payments.length === 0 ? (
                          <p className="party-pay-empty">Payments will show up here.</p>
                        ) : (
                          party.payments.map((payment) => (
                            <SwipePaymentRow
                              key={payment.id}
                              payment={payment}
                              disabled={party.archived}
                              onDelete={() => setPendingRemovePayment({ partyId: party.id, payment })}
                            />
                          ))
                        )}
                        {!party.archived && party.amount === 0 && (
                          <button
                            type="button"
                            className="party-archive-link"
                            onClick={() => setPendingArchive({ party, archive: true })}
                          >
                            Move to archive
                          </button>
                        )}
                        {party.archived && (
                          <div className="party-archive-actions">
                            <button
                              type="button"
                              className="party-archive-link"
                              onClick={() => setPendingArchive({ party, archive: false })}
                            >
                              Restore
                            </button>
                            <button
                              type="button"
                              className="party-archive-link danger"
                              onClick={() => setPendingDeleteForever(party)}
                            >
                              Delete forever
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </>
      )}

      {pendingRemovePayment && (
        <ConfirmDialog
          title="Remove this payment?"
          detail={`${formatMoney(pendingRemovePayment.payment.amount)} will go back onto ${
            parties.find((party) => party.id === pendingRemovePayment.partyId)?.name ?? "the balance"
          }.`}
          confirmLabel="Remove"
          onCancel={() => setPendingRemovePayment(null)}
          onConfirm={() => {
            onChange((current) =>
              current.map((party) =>
                party.id === pendingRemovePayment.partyId
                  ? removePartyPayment(party, pendingRemovePayment.payment.id)
                  : party,
              ),
            )
            setPendingRemovePayment(null)
          }}
        />
      )}

      {pendingArchive && (
        <ConfirmDialog
          title={pendingArchive.archive ? "Move to archive?" : "Restore from archive?"}
          detail={
            pendingArchive.archive
              ? `${pendingArchive.party.name} will leave the active list. Payment history stays.`
              : `${pendingArchive.party.name} will return to the active list.`
          }
          confirmLabel={pendingArchive.archive ? "Archive" : "Restore"}
          onCancel={() => setPendingArchive(null)}
          onConfirm={() => {
            patchParty(pendingArchive.party.id, {
              archived: pendingArchive.archive,
              expanded: pendingArchive.archive ? false : pendingArchive.party.expanded,
            })
            setPendingArchive(null)
          }}
        />
      )}

      {pendingDeleteForever && (
        <ConfirmDialog
          title="Delete forever?"
          detail={`${pendingDeleteForever.name} and all payment history will be permanently removed.`}
          confirmLabel="Delete forever"
          onCancel={() => setPendingDeleteForever(null)}
          onConfirm={() => {
            onChange((current) => current.filter((party) => party.id !== pendingDeleteForever.id))
            setPendingDeleteForever(null)
          }}
        />
      )}
    </div>
  )
}

function EntriesRegister({
  monthLabel,
  categories,
  entries,
  familyIds,
  myEmail,
  onUpdate,
  onRemove,
  onClose,
}: {
  monthLabel: string
  categories: Category[]
  entries: Entry[]
  familyIds: Set<string>
  myEmail: string | null
  onUpdate: (entry: Entry) => void
  onRemove: (id: string) => void
  onClose: () => void
}) {
  const [categoryId, setCategoryId] = useState<string | null>(null)
  const [todayOnly, setTodayOnly] = useState(false)
  const [editing, setEditing] = useState<Entry | null>(null)
  // Full month diary: Temps included here; Budget pie still stays monthly-only.
  const chipCategories = useMemo(() => categories.filter((category) => !category.archived), [categories])
  const byId = useMemo(() => new Map(categories.map((category) => [category.id, category])), [categories])
  const monthEntries = useMemo(() => entriesInMonth(entries), [entries])
  const visible = useMemo(
    () => filterEntries(monthEntries, { categoryId, todayOnly, today }),
    [monthEntries, categoryId, todayOnly],
  )
  const groups = useMemo(() => groupEntriesByDate(visible), [visible])
  const filteredTotal = totalSpent(visible)
  const editingLive = editing ? entries.find((entry) => entry.id === editing.id) ?? null : null

  return (
    <div className="settings">
      <header className="toolbar">
        <strong className="settings-title">This month</strong>
        <button type="button" className="settings-close" aria-label="Close" onClick={onClose}>
          <CloseIcon />
        </button>
      </header>
      <div className="settings-body entries-body">
        <p className="eyebrow">{monthLabel}</p>
        <div className="entries-summary">
          <span>{visible.length} {visible.length === 1 ? "entry" : "entries"}</span>
          <strong>{formatMoney(filteredTotal)}</strong>
        </div>

        <div className="segment date-segment" role="tablist" aria-label="Date filter">
          <button
            type="button"
            role="tab"
            aria-selected={!todayOnly}
            className={!todayOnly ? "seg on" : "seg"}
            onClick={() => setTodayOnly(false)}
          >
            All days
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={todayOnly}
            className={todayOnly ? "seg on" : "seg"}
            onClick={() => setTodayOnly(true)}
          >
            Today
          </button>
        </div>

        <div className="filter-chips" role="listbox" aria-label="Category filter">
          <button
            type="button"
            className={categoryId === null ? "filter-chip on" : "filter-chip"}
            onClick={() => setCategoryId(null)}
          >
            All
          </button>
          {chipCategories.map((category) => (
            <button
              key={category.id}
              type="button"
              className={categoryId === category.id ? "filter-chip on" : "filter-chip"}
              onClick={() => setCategoryId(category.id)}
            >
              <i className="chip-dot" style={{ background: category.color }} aria-hidden="true" />
              {category.name}
              {category.temporary ? " · Temp" : ""}
              {familyIds.has(category.id) ? " · Family" : ""}
            </button>
          ))}
        </div>

        {groups.length === 0 ? (
          <div className="empty">
            <p>No spending matches these filters.</p>
          </div>
        ) : (
          <div className="entry-groups">
            {groups.map((group) => (
              <section key={group.date} className="entry-group">
                <div className="entry-group-head">
                  <span>{formatEntryDay(group.date)}</span>
                  <span className="soft">{formatMoney(group.total)}</span>
                </div>
                <ul className="entry-rows">
                  {group.entries.map((entry) => {
                    const category = byId.get(entry.categoryId)
                    return (
                      <li key={entry.id}>
                        <button type="button" className="entry-row" onClick={() => setEditing(entry)}>
                          <span
                            className="marker"
                            style={{ background: category?.color ?? "#8B949E" }}
                            aria-hidden="true"
                          />
                          <div className="entry-copy">
                            <strong>
                              {category?.name ?? "Removed category"}
                              {category?.temporary ? <span className="temp-badge inline">Temp</span> : null}
                            </strong>
                            <EntryNote note={entry.note} author={authorLabel(entry.by, myEmail)} />
                          </div>
                          <span className="amt">{formatMoney(entry.amount)}</span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>

      {editingLive && (
        <EditEntrySheet
          entry={editingLive}
          categories={chipCategories}
          familyIds={familyIds}
          onClose={() => setEditing(null)}
          onSave={(next) => {
            onUpdate(next)
            setEditing(null)
          }}
          onRemove={() => {
            onRemove(editingLive.id)
            setEditing(null)
          }}
        />
      )}
    </div>
  )
}

function CategorySettingsList({
  categories,
  limitLabel,
  emptyLabel,
  actionLabel,
  onChange,
  onAction,
  onEditColor,
}: {
  categories: Category[]
  limitLabel: string
  emptyLabel: string
  actionLabel: string
  onChange: (categories: Category[]) => void
  onAction: (category: Category) => void
  onEditColor: (category: Category) => void
}) {
  const listRef = useRef<HTMLDivElement>(null)
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const draggingIdRef = useRef<string | null>(null)
  const categoriesRef = useRef(categories)
  categoriesRef.current = categories

  function moveCategoryTo(id: string, toIndex: number) {
    const list = categoriesRef.current
    const fromIndex = list.findIndex((category) => category.id === id)
    if (fromIndex < 0 || toIndex < 0 || toIndex >= list.length || fromIndex === toIndex) return
    const next = [...list]
    const [item] = next.splice(fromIndex, 1)
    next.splice(toIndex, 0, item)
    onChange(next)
  }

  function indexFromClientY(clientY: number): number {
    const rows = listRef.current?.querySelectorAll<HTMLElement>("[data-cat-id]")
    if (!rows || rows.length === 0) return 0
    for (let i = 0; i < rows.length; i += 1) {
      const rect = rows[i].getBoundingClientRect()
      if (clientY < rect.top + rect.height / 2) return i
    }
    return rows.length - 1
  }

  function startDrag(id: string, event: ReactPointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 || categories.length < 2) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    draggingIdRef.current = id
    setDraggingId(id)
    document.body.style.userSelect = "none"
    document.body.style.cursor = "grabbing"

    const onMove = (ev: PointerEvent) => {
      const dragId = draggingIdRef.current
      if (!dragId) return
      moveCategoryTo(dragId, indexFromClientY(ev.clientY))
    }
    const onUp = () => {
      draggingIdRef.current = null
      setDraggingId(null)
      document.body.style.userSelect = ""
      document.body.style.cursor = ""
      document.removeEventListener("pointermove", onMove)
      document.removeEventListener("pointerup", onUp)
      document.removeEventListener("pointercancel", onUp)
    }
    document.addEventListener("pointermove", onMove)
    document.addEventListener("pointerup", onUp)
    document.addEventListener("pointercancel", onUp)
  }

  if (categories.length === 0) {
    return (
      <div className="settings-card">
        <div className="settings-row">
          <span className="opt-sub">{emptyLabel}</span>
        </div>
      </div>
    )
  }
  return (
    <div className="settings-card" ref={listRef}>
      {categories.map((category) => (
        <div
          className={`settings-row category-settings-row${draggingId === category.id ? " dragging" : ""}`}
          data-cat-id={category.id}
          key={category.id}
        >
          <button
            type="button"
            className="drag-handle"
            aria-label={`Drag to reorder ${category.name}`}
            disabled={categories.length < 2}
            onPointerDown={(event) => startDrag(category.id, event)}
          >
            ⠿
          </button>
          <button
            type="button"
            className="swatch-btn"
            style={{ background: category.color }}
            aria-label={`${category.name} color`}
            onClick={() => onEditColor(category)}
          />
          <input
            className="cat-input"
            value={category.name}
            aria-label="Category name"
            onChange={(event) =>
              onChange(categories.map((item) => (item.id === category.id ? { ...item, name: event.target.value } : item)))
            }
          />
          <input
            className="limit-input"
            inputMode="decimal"
            placeholder={limitLabel}
            value={category.limit ? (category.limit / 100).toString() : ""}
            aria-label={`${category.name} ${limitLabel.toLowerCase()}`}
            onChange={(event) => {
              const parsed = parseMoneyInput(event.target.value)
              onChange(categories.map((item) => (item.id === category.id ? { ...item, limit: parsed ?? 0 } : item)))
            }}
          />
          <button
            type="button"
            className="remove-btn"
            aria-label={`${actionLabel} ${category.name}`}
            onClick={() => onAction(category)}
          >
            {actionLabel}
          </button>
        </div>
      ))}
    </div>
  )
}

function BudgetSettings({
  groups,
  onChange,
  onRemove,
  onArchive,
  onMove,
  onClose,
}: {
  groups: BudgetGroup[]
  onChange: (budget: BudgetId, categories: Category[]) => void
  onRemove: (budget: BudgetId, id: string) => void
  onArchive: (budget: BudgetId, id: string) => void
  onMove: (id: string, from: BudgetId) => void
  onClose: () => void
}) {
  const [chosen, setChosen] = useState<BudgetId>("personal")
  const group = groups.find((item) => item.id === chosen) ?? groups[0]

  return (
    <div className="settings">
      <header className="toolbar">
        <strong className="settings-title">Budget settings</strong>
        <button type="button" className="settings-close" aria-label="Close" onClick={onClose}>
          <CloseIcon />
        </button>
      </header>
      {groups.length > 1 && (
        <div className="segment" role="tablist" aria-label="Budget">
          {groups.map(({ id }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={group.id === id}
              className={group.id === id ? "seg on" : "seg"}
              onClick={() => setChosen(id)}
            >
              {budgetLabel[id]}
            </button>
          ))}
        </div>
      )}
      <BudgetSettingsBody
        key={group.id}
        budget={group.id}
        categories={group.categories}
        entries={group.entries}
        onChange={(next) => onChange(group.id, next)}
        onRemove={(id) => onRemove(group.id, id)}
        onArchive={(id) => onArchive(group.id, id)}
        onMove={groups.length > 1 ? (id) => onMove(id, group.id) : undefined}
      />
    </div>
  )
}

function BudgetSettingsBody({
  budget,
  categories,
  entries,
  onChange,
  onRemove,
  onArchive,
  onMove,
}: {
  budget: BudgetId
  categories: Category[]
  entries: Entry[]
  onChange: (categories: Category[]) => void
  onRemove: (id: string) => void
  onArchive: (id: string) => void
  onMove?: (id: string) => void
}) {
  const monthly = monthlyCategories(categories)
  const temps = temporaryCategories(categories)
  const [draftName, setDraftName] = useState("")
  const [draftLimit, setDraftLimit] = useState("")
  const [draftColor, setDraftColor] = useState(() => nextCategoryColor(categories))
  const [tempName, setTempName] = useState("")
  const [tempGoal, setTempGoal] = useState("")
  const [tempColor, setTempColor] = useState(() => nextCategoryColor(categories))
  const [colorEdit, setColorEdit] = useState<{ id: string | "draft" | "temp-draft"; label: string; value: string } | null>(null)
  const [pendingRemove, setPendingRemove] = useState<Category | null>(null)
  const [pendingArchive, setPendingArchive] = useState<Category | null>(null)
  const [moveId, setMoveId] = useState("")
  const [pendingMove, setPendingMove] = useState<Category | null>(null)
  const moveCount = pendingMove ? entries.filter((entry) => entry.categoryId === pendingMove.id).length : 0
  const moveTarget = budgetLabel[budget === "family" ? "personal" : "family"]

  function patchActive(slice: Category[], temporary: boolean) {
    const hidden = categories.filter((item) => item.temporary !== temporary || item.archived)
    onChange(temporary ? [...hidden, ...slice] : [...slice, ...hidden])
  }

  function addCategory(event: FormEvent) {
    event.preventDefault()
    const name = draftName.trim()
    if (!name) return
    const parsed = parseMoneyInput(draftLimit)
    const next = [...categories, { id: newId(), name, limit: parsed ?? 0, color: draftColor, temporary: false, archived: false }]
    onChange(next)
    setDraftName("")
    setDraftLimit("")
    setDraftColor(nextCategoryColor(next))
  }

  function addTemporary(event: FormEvent) {
    event.preventDefault()
    const name = tempName.trim()
    if (!name) return
    const parsed = parseMoneyInput(tempGoal)
    const next = [...categories, { id: newId(), name, limit: parsed ?? 0, color: tempColor, temporary: true, archived: false }]
    onChange(next)
    setTempName("")
    setTempGoal("")
    setTempColor(nextCategoryColor(next))
  }

  const pendingEntryCount = pendingRemove
    ? entries.filter((entry) => entry.categoryId === pendingRemove.id).length
    : 0
  const pendingArchiveCount = pendingArchive
    ? entries.filter((entry) => entry.categoryId === pendingArchive.id).length
    : 0

  return (
    <>
      <div className="settings-body">
        <p className="settings-label">Categories</p>
        <CategorySettingsList
          categories={monthly}
          limitLabel="Limit"
          emptyLabel="No categories yet"
          actionLabel="Remove"
          onChange={(slice) => patchActive(slice, false)}
          onAction={setPendingRemove}
          onEditColor={(category) => setColorEdit({ id: category.id, label: `${category.name} color`, value: category.color })}
        />

        <p className="settings-label">Add category</p>
        <form className="settings-add" onSubmit={addCategory}>
          <button
            type="button"
            className="swatch-btn"
            style={{ background: draftColor }}
            aria-label="New category color"
            onClick={() => setColorEdit({ id: "draft", label: "Category color", value: draftColor })}
          />
          <input
            value={draftName}
            onChange={(event) => setDraftName(event.target.value)}
            placeholder="Name"
            aria-label="New category name"
          />
          <input
            value={draftLimit}
            onChange={(event) => setDraftLimit(event.target.value)}
            inputMode="decimal"
            placeholder="Limit"
            aria-label="Monthly limit"
          />
          <button type="submit" className="menu-btn on" disabled={!draftName.trim()}>
            Add
          </button>
        </form>

        <p className="settings-label">Temporary</p>
        <CategorySettingsList
          categories={temps}
          limitLabel="Goal"
          emptyLabel="No temporary categories yet"
          actionLabel="Archive"
          onChange={(slice) => patchActive(slice, true)}
          onAction={setPendingArchive}
          onEditColor={(category) => setColorEdit({ id: category.id, label: `${category.name} color`, value: category.color })}
        />

        <p className="settings-label">Add temporary</p>
        <form className="settings-add" onSubmit={addTemporary}>
          <button
            type="button"
            className="swatch-btn"
            style={{ background: tempColor }}
            aria-label="New temporary color"
            onClick={() => setColorEdit({ id: "temp-draft", label: "Temporary color", value: tempColor })}
          />
          <input
            value={tempName}
            onChange={(event) => setTempName(event.target.value)}
            placeholder="Navidad"
            aria-label="New temporary name"
          />
          <input
            value={tempGoal}
            onChange={(event) => setTempGoal(event.target.value)}
            inputMode="decimal"
            placeholder="Goal"
            aria-label="Event goal"
          />
          <button type="submit" className="menu-btn on" disabled={!tempName.trim()}>
            Add
          </button>
        </form>

        {onMove && (
          <>
            <p className="settings-label">Move to {moveTarget}</p>
            <form
              className="family-form"
              onSubmit={(event) => {
                event.preventDefault()
                setPendingMove(categories.find((category) => category.id === moveId) ?? null)
              }}
            >
              <select
                className="popup-field"
                value={moveId}
                aria-label={`Category to move to ${moveTarget}`}
                onChange={(event) => setMoveId(event.target.value)}
              >
                <option value="">Pick a category</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                    {category.archived ? " · Archived" : ""}
                  </option>
                ))}
              </select>
              <button type="submit" className="menu-btn on" disabled={!moveId}>
                Move
              </button>
            </form>
          </>
        )}
      </div>

      {pendingMove && onMove && (
        <ConfirmDialog
          title={`Move ${pendingMove.name} to ${moveTarget}?`}
          detail={`${
            moveCount > 0 ? `Its ${moveCount} ${moveCount === 1 ? "entry goes" : "entries go"} with it. ` : ""
          }${
            budget === "family"
              ? "Everyone else in Family stops seeing it."
              : "Everyone in Family will see it, notes included."
          }`}
          confirmLabel="Move"
          onCancel={() => setPendingMove(null)}
          onConfirm={() => {
            onMove(pendingMove.id)
            setMoveId("")
            setPendingMove(null)
          }}
        />
      )}

      {colorEdit && (
        <ColorDialog
          label={colorEdit.label}
          value={colorEdit.value}
          onClose={() => setColorEdit(null)}
          onSave={(hex) => {
            if (colorEdit.id === "draft") setDraftColor(hex)
            else if (colorEdit.id === "temp-draft") setTempColor(hex)
            else onChange(categories.map((item) => (item.id === colorEdit.id ? { ...item, color: hex } : item)))
            setColorEdit(null)
          }}
        />
      )}

      {pendingRemove && (
        <ConfirmDialog
          title="Remove this category?"
          detail={
            pendingEntryCount > 0
              ? `${pendingRemove.name} and its ${pendingEntryCount} ${pendingEntryCount === 1 ? "entry" : "entries"} will be removed.`
              : `${pendingRemove.name} will be removed.`
          }
          confirmLabel="Remove"
          onCancel={() => setPendingRemove(null)}
          onConfirm={() => {
            onRemove(pendingRemove.id)
            setPendingRemove(null)
          }}
        />
      )}

      {pendingArchive && (
        <ConfirmDialog
          title="Archive this temporary category?"
          detail={
            pendingArchiveCount > 0
              ? `${pendingArchive.name} leaves Budget. Its ${pendingArchiveCount} ${pendingArchiveCount === 1 ? "entry stays" : "entries stay"} for later history.`
              : `${pendingArchive.name} leaves Budget. You can bring the spending back in a later history view.`
          }
          confirmLabel="Archive"
          onCancel={() => setPendingArchive(null)}
          onConfirm={() => {
            onArchive(pendingArchive.id)
            setPendingArchive(null)
          }}
        />
      )}
    </>
  )
}

function PartySettings({
  kind,
  parties,
  onChange,
  onRemove,
}: {
  kind: "debts" | "loans"
  parties: Party[]
  onChange: (parties: Party[] | ((current: Party[]) => Party[])) => void
  onRemove: (id: string) => void
}) {
  const active = useMemo(
    () => sortPartiesByStarted(parties.filter((party) => !party.archived)),
    [parties],
  )
  const [drafts, setDrafts] = useState<Record<string, { name: string; amount: string }>>({})
  const [colorEdit, setColorEdit] = useState<{ id: string; label: string; value: string } | null>(null)
  const [dateEdit, setDateEdit] = useState<Party | null>(null)
  const [pending, setPending] = useState<
    | { type: "remove"; party: Party }
    | { type: "name"; party: Party; value: string }
    | { type: "amount"; party: Party; value: number }
    | { type: "started"; party: Party; value: string }
    | { type: "color"; party: Party; value: string }
    | null
  >(null)
  const emptyLabel = kind === "debts" ? "No active debts" : "No active loans"
  const noun = kind === "debts" ? "debt" : "loan"

  useEffect(() => {
    setDrafts((current) => {
      const next: Record<string, { name: string; amount: string }> = {}
      for (const party of active) {
        next[party.id] = current[party.id] ?? {
          name: party.name,
          amount: party.amount ? (party.amount / 100).toString() : "",
        }
      }
      return next
    })
  }, [active])

  function draftFor(party: Party) {
    return drafts[party.id] ?? {
      name: party.name,
      amount: party.amount ? (party.amount / 100).toString() : "",
    }
  }

  function patchDraft(id: string, patch: Partial<{ name: string; amount: string }>) {
    setDrafts((current) => ({
      ...current,
      [id]: { ...current[id], ...patch },
    }))
  }

  function commitPending() {
    if (!pending) return
    if (pending.type === "remove") {
      onRemove(pending.party.id)
    } else if (pending.type === "name") {
      onChange((current) =>
        current.map((item) => (item.id === pending.party.id ? { ...item, name: pending.value } : item)),
      )
      patchDraft(pending.party.id, { name: pending.value })
    } else if (pending.type === "amount") {
      onChange((current) =>
        current.map((item) => (item.id === pending.party.id ? { ...item, amount: pending.value } : item)),
      )
      patchDraft(pending.party.id, { amount: pending.value ? (pending.value / 100).toString() : "" })
    } else if (pending.type === "started") {
      onChange((current) =>
        current.map((item) => (item.id === pending.party.id ? { ...item, started: pending.value } : item)),
      )
    } else {
      onChange((current) =>
        current.map((item) => (item.id === pending.party.id ? { ...item, color: pending.value } : item)),
      )
    }
    setPending(null)
  }

  function cancelPending() {
    if (pending?.type === "name" || pending?.type === "amount") {
      patchDraft(pending.party.id, {
        name: pending.party.name,
        amount: pending.party.amount ? (pending.party.amount / 100).toString() : "",
      })
    }
    setPending(null)
  }

  const confirmCopy =
    pending?.type === "remove"
      ? {
          title: `Remove this ${noun}?`,
          detail: `${pending.party.name} and its payment history will be removed.`,
          confirmLabel: "Remove",
        }
      : pending?.type === "name"
        ? {
            title: "Change name?",
            detail: `Rename ${pending.party.name} to ${pending.value}.`,
            confirmLabel: "Change",
          }
        : pending?.type === "amount"
          ? {
              title: "Change amount left?",
              detail: `Set ${pending.party.name} to ${formatMoney(pending.value)}. This does not add a payment.`,
              confirmLabel: "Change",
            }
          : pending?.type === "started"
            ? {
                title: "Change start date?",
                detail: `Set ${pending.party.name} as started ${formatMonthDayYear(pending.value)}.`,
                confirmLabel: "Change",
              }
            : pending?.type === "color"
              ? {
                  title: "Change color?",
                  detail: `Update the color for ${pending.party.name}.`,
                  confirmLabel: "Change",
                }
              : null

  return (
    <div className="party-settings">
      <p className="settings-label">{kind === "debts" ? "Who you owe" : "Who owes you"}</p>
      <div className="settings-card">
        {active.length === 0 && (
          <div className="settings-row">
            <span className="opt-sub">{emptyLabel}</span>
          </div>
        )}
        {active.map((party) => {
          const draft = draftFor(party)
          return (
            <div className="settings-row category-settings-row party-settings-row" key={party.id}>
              <button
                type="button"
                className="swatch-btn"
                style={{ background: party.color }}
                aria-label={`${party.name} color`}
                onClick={() => setColorEdit({ id: party.id, label: `${party.name} color`, value: party.color })}
              />
              <input
                className="cat-input"
                value={draft.name}
                aria-label="Name"
                onChange={(event) => patchDraft(party.id, { name: event.target.value })}
                onBlur={() => {
                  const next = draft.name.trim()
                  if (!next || next === party.name) {
                    if (next !== draft.name) patchDraft(party.id, { name: party.name })
                    return
                  }
                  setPending({ type: "name", party, value: next })
                }}
              />
              <input
                className="limit-input"
                inputMode="decimal"
                placeholder="Amount"
                value={draft.amount}
                aria-label={`${party.name} amount`}
                onChange={(event) => patchDraft(party.id, { amount: event.target.value })}
                onBlur={() => {
                  const parsed = parseMoneyInput(draft.amount)
                  if (parsed == null) {
                    patchDraft(party.id, { amount: party.amount ? (party.amount / 100).toString() : "" })
                    return
                  }
                  if (parsed === party.amount) return
                  setPending({ type: "amount", party, value: parsed })
                }}
              />
              <button
                type="button"
                className="date-btn started-input"
                aria-label={`${party.name} start date`}
                onClick={() => setDateEdit(party)}
              >
                {formatMonthDayYear(party.started || today)}
              </button>
              <button
                type="button"
                className="remove-btn"
                aria-label={`Remove ${party.name}`}
                onClick={() => setPending({ type: "remove", party })}
              >
                Remove
              </button>
            </div>
          )
        })}
      </div>

      {colorEdit && (
        <ColorDialog
          label={colorEdit.label}
          value={colorEdit.value}
          onClose={() => setColorEdit(null)}
          onSave={(hex) => {
            const party = active.find((item) => item.id === colorEdit.id)
            setColorEdit(null)
            if (!party || party.color === hex) return
            setPending({ type: "color", party, value: hex })
          }}
        />
      )}

      {dateEdit && (
        <DateDialog
          label="Started"
          value={dateEdit.started || today}
          onClose={() => setDateEdit(null)}
          onSave={(iso) => {
            const party = dateEdit
            setDateEdit(null)
            if (!iso || iso === party.started) return
            setPending({ type: "started", party, value: iso })
          }}
        />
      )}

      {pending && confirmCopy && (
        <ConfirmDialog
          title={confirmCopy.title}
          detail={confirmCopy.detail}
          confirmLabel={confirmCopy.confirmLabel}
          onCancel={cancelPending}
          onConfirm={commitPending}
        />
      )}
    </div>
  )
}

function useSwipeReveal() {
  const [offset, setOffset] = useState(0)
  const [dragging, setDragging] = useState(false)
  const startX = useRef(0)
  const startOffset = useRef(0)
  const opened = offset <= -72

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    startX.current = event.clientX
    startOffset.current = offset
    setDragging(true)
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (!dragging) return
    const delta = event.clientX - startX.current
    setOffset(Math.min(0, Math.max(-88, startOffset.current + delta)))
  }

  function endDrag() {
    if (!dragging) return
    setDragging(false)
    setOffset((current) => (current <= -48 ? -72 : 0))
  }

  function close() {
    setOffset(0)
  }

  return { offset, dragging, opened, onPointerDown, onPointerMove, endDrag, close }
}

function SwipeEntryRow({
  entry,
  category,
  author,
  onDelete,
}: {
  entry: Entry
  category: Category | undefined
  author: string | null
  onDelete: () => void
}) {
  const swipe = useSwipeReveal()

  return (
    <div className="entry-swipe">
      <button
        type="button"
        className="entry-swipe-delete"
        tabIndex={swipe.opened ? 0 : -1}
        onClick={() => {
          swipe.close()
          onDelete()
        }}
      >
        Delete
      </button>
      <div
        className={`entry-row static${swipe.dragging ? " dragging" : ""}`}
        style={{ transform: `translateX(${swipe.offset}px)` }}
        onPointerDown={swipe.onPointerDown}
        onPointerMove={swipe.onPointerMove}
        onPointerUp={swipe.endDrag}
        onPointerCancel={swipe.endDrag}
      >
        <span className="marker" style={{ background: category?.color ?? "#8B949E" }} aria-hidden="true" />
        <div className="entry-copy">
          <strong>
            {category?.name ?? "Removed category"}
            {category?.temporary ? <span className="temp-badge inline">Temp</span> : null}
            {category?.archived ? <span className="temp-badge inline archived">Archived</span> : null}
          </strong>
          <EntryNote note={entry.note} author={author} />
        </div>
        <span className="amt">{formatMoney(entry.amount)}</span>
      </div>
    </div>
  )
}

function EntryNote({ note, author }: { note: string; author: string | null }) {
  const text = [author, note].filter(Boolean).join(" · ")
  return text ? <span className="entry-note">{text}</span> : null
}

function SwipePaymentRow({
  payment,
  disabled,
  onDelete,
}: {
  payment: PartyPayment
  disabled?: boolean
  onDelete: () => void
}) {
  const swipe = useSwipeReveal()

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (disabled) return
    swipe.onPointerDown(event)
  }

  return (
    <div className={`party-pay-swipe${disabled ? " locked" : ""}`}>
      {!disabled && (
        <button
          type="button"
          className="party-pay-delete"
          tabIndex={swipe.opened ? 0 : -1}
          onClick={() => {
            swipe.close()
            onDelete()
          }}
        >
          Delete
        </button>
      )}
      <div
        className={`party-pay-row${swipe.dragging ? " dragging" : ""}`}
        style={{ transform: `translateX(${swipe.offset}px)` }}
        onPointerDown={onPointerDown}
        onPointerMove={disabled ? undefined : swipe.onPointerMove}
        onPointerUp={disabled ? undefined : swipe.endDrag}
        onPointerCancel={disabled ? undefined : swipe.endDrag}
      >
        <div>
          <span className="party-pay-note">{payment.note || "Payment"}</span>
          <span className="party-pay-when">{formatMonthDayYear(payment.date)}</span>
        </div>
        <span className="party-pay-amt">−{formatMoney(payment.amount)}</span>
      </div>
    </div>
  )
}

function ConfirmDialog({
  title,
  detail,
  confirmLabel,
  onCancel,
  onConfirm,
}: {
  title: string
  detail: string
  confirmLabel: string
  onCancel: () => void
  onConfirm: () => void
}) {
  const popup = usePopupExit(onCancel)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      event.stopImmediatePropagation()
      popup.finish()
    }
    document.addEventListener("keydown", onKey, true)
    return () => document.removeEventListener("keydown", onKey, true)
  }, [popup.finish])

  return (
    <div className={popup.leaving ? "popup leaving" : "popup"} onMouseDown={popup.finish}>
      <div
        className={popup.leaving ? "picker-card leaving" : "picker-card"}
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <h2 id="confirm-title">{title}</h2>
        <p className="delete-detail">{detail}</p>
        <div className="picker-actions">
          <span />
          <div className="picker-actions-right">
            <button type="button" className="menu-btn" onClick={popup.finish} autoFocus>
              Cancel
            </button>
            <button type="button" className="text-danger" onClick={onConfirm}>
              {confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function DriveConnectChoice({
  onCancel,
  onFresh,
  onUseLocal,
}: {
  onCancel: () => void
  onFresh: () => void
  onUseLocal: () => void
}) {
  const popup = usePopupExit(onCancel)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      event.stopImmediatePropagation()
      popup.finish()
    }
    document.addEventListener("keydown", onKey, true)
    return () => document.removeEventListener("keydown", onKey, true)
  }, [popup.finish])

  return (
    <div className={popup.leaving ? "popup leaving" : "popup"} onMouseDown={popup.finish}>
      <div
        className={popup.leaving ? "picker-card leaving" : "picker-card"}
        role="dialog"
        aria-modal="true"
        aria-labelledby="drive-connect-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <h2 id="drive-connect-title">Connect Google Drive</h2>
        <p className="delete-detail">
          This browser already has data. Start a clean Drive file, or upload what’s here.
        </p>
        <div className="drive-connect-actions">
          <button type="button" className="menu-btn" onClick={popup.finish}>
            Cancel
          </button>
          <button type="button" className="menu-btn" onClick={onFresh}>
            Start fresh
          </button>
          <button type="button" className="save-btn" onClick={onUseLocal} autoFocus>
            Use this browser
          </button>
        </div>
      </div>
    </div>
  )
}

function EditEntrySheet({
  entry,
  categories,
  familyIds,
  onClose,
  onSave,
  onRemove,
}: {
  entry: Entry
  categories: Category[]
  familyIds: Set<string>
  onClose: () => void
  onSave: (entry: Entry) => void
  onRemove: () => void
}) {
  const [categoryId, setCategoryId] = useState(entry.categoryId)
  const [amount, setAmount] = useState(() => (entry.amount / 100).toString())
  const [date, setDate] = useState(entry.date)
  const [note, setNote] = useState(entry.note)
  const [dateOpen, setDateOpen] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const amountRef = useRef<HTMLInputElement>(null)
  const parsed = useMemo(() => parseMoneyInput(amount), [amount])
  const popup = usePopupExit(onClose)
  const dateOk = /^\d{4}-\d{2}-\d{2}$/.test(date)
  const categoryOk = categories.some((category) => category.id === categoryId)

  useEffect(() => {
    const field = amountRef.current
    if (!field) return
    field.focus()
    field.select()
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      event.stopImmediatePropagation()
      if (dateOpen || confirmRemove) return
      popup.finish()
    }
    document.addEventListener("keydown", onKey, true)
    return () => document.removeEventListener("keydown", onKey, true)
  }, [popup.finish, dateOpen, confirmRemove])

  function submit(event: FormEvent) {
    event.preventDefault()
    if (parsed == null || parsed <= 0 || !dateOk || !categoryOk) return
    onSave({ ...entry, categoryId, amount: parsed, date, note: note.trim() })
  }

  return (
    <>
      <div className={popup.leaving ? "popup leaving" : "popup"} onMouseDown={popup.finish}>
        <form
          className={popup.leaving ? "picker-card leaving" : "picker-card"}
          onMouseDown={(event) => event.stopPropagation()}
          onSubmit={submit}
        >
          <h2>Edit entry</h2>
          <label className="field-label">
            Category
            <select
              className="popup-field"
              value={categoryId}
              onChange={(event) => setCategoryId(event.target.value)}
            >
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {familyIds.has(category.id) ? `${category.name} · Family` : category.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field-label">
            Amount
            <input
              ref={amountRef}
              className="popup-field"
              inputMode="decimal"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              placeholder="0.00"
            />
          </label>
          <label className="field-label">
            Date
            <button type="button" className="date-btn" onClick={() => setDateOpen(true)}>
              {formatMonthDay(date)}
            </button>
          </label>
          <label className="field-label">
            Note
            <textarea
              className="popup-field popup-note"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Optional"
              rows={3}
            />
          </label>
          <div className="picker-actions">
            <button type="button" className="text-danger" onClick={() => setConfirmRemove(true)}>
              Delete
            </button>
            <div className="picker-actions-right">
              <button type="button" className="menu-btn" onClick={popup.finish}>Cancel</button>
              <button
                type="submit"
                className="save-btn"
                disabled={parsed == null || parsed <= 0 || !dateOk || !categoryOk}
              >
                Save
              </button>
            </div>
          </div>
        </form>
      </div>
      {dateOpen && (
        <DateDialog
          label="Entry date"
          value={date}
          onClose={() => setDateOpen(false)}
          onSave={(iso) => {
            if (iso) setDate(iso)
            setDateOpen(false)
          }}
        />
      )}
      {confirmRemove && (
        <ConfirmDialog
          title="Delete this entry?"
          detail={`${formatMoney(entry.amount)} will be removed from this month.`}
          confirmLabel="Delete"
          onCancel={() => setConfirmRemove(false)}
          onConfirm={onRemove}
        />
      )}
    </>
  )
}

function SpendSheet({
  category,
  budget,
  onClose,
  onSave,
  onArchive,
}: {
  category: Category
  budget: string | null
  onClose: () => void
  onSave: (amount: number, note: string) => void
  onArchive?: () => void
}) {
  const [amount, setAmount] = useState("")
  const [note, setNote] = useState("")
  const [confirmArchive, setConfirmArchive] = useState(false)
  const amountRef = useRef<HTMLInputElement>(null)
  const parsed = useMemo(() => parseMoneyInput(amount), [amount])
  const popup = usePopupExit(onClose)

  useEffect(() => {
    const field = amountRef.current
    if (!field) return
    field.focus()
    field.select()
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      event.stopImmediatePropagation()
      if (confirmArchive) {
        setConfirmArchive(false)
        return
      }
      popup.finish()
    }
    document.addEventListener("keydown", onKey, true)
    return () => document.removeEventListener("keydown", onKey, true)
  }, [popup.finish, confirmArchive])

  function submit(event: FormEvent) {
    event.preventDefault()
    if (parsed == null || parsed <= 0) return
    onSave(parsed, note.trim())
  }

  return (
    <>
      <div className={popup.leaving ? "popup leaving" : "popup"} onMouseDown={popup.finish}>
        <form
          className={popup.leaving ? "picker-card leaving" : "picker-card"}
          onMouseDown={(event) => event.stopPropagation()}
          onSubmit={submit}
        >
          <h2>
            {category.name}
            {category.temporary ? <span className="temp-badge inline">Temp</span> : null}
          </h2>
          <p className="sheet-note">{budget ? `${budget} · ` : ""}{category.temporary ? "How much for this event?" : "How much did you spend?"}</p>
          <label className="field-label">
            Amount
            <input
              ref={amountRef}
              className="popup-field"
              inputMode="decimal"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              placeholder="0.00"
            />
          </label>
          <label className="field-label">
            Note
            <textarea
              className="popup-field popup-note"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Optional"
              rows={3}
            />
          </label>
          <div className="picker-actions">
            {onArchive ? (
              <button type="button" className="text-danger" onClick={() => setConfirmArchive(true)}>
                Archive
              </button>
            ) : (
              <span />
            )}
            <div className="picker-actions-right">
              <button type="button" className="menu-btn" onClick={popup.finish}>Cancel</button>
              <button type="submit" className="save-btn" disabled={parsed == null || parsed <= 0}>Save</button>
            </div>
          </div>
        </form>
      </div>
      {confirmArchive && onArchive && (
        <ConfirmDialog
          title="Archive this temporary category?"
          detail={`${category.name} leaves Budget. Its spending stays for later history.`}
          confirmLabel="Archive"
          onCancel={() => setConfirmArchive(false)}
          onConfirm={onArchive}
        />
      )}
    </>
  )
}

function PaymentSheet({
  kind,
  party,
  onClose,
  onSave,
}: {
  kind: "debts" | "loans"
  party: Party
  onClose: () => void
  onSave: (payment: { amount: number; date: string; note: string }) => void
}) {
  const [amount, setAmount] = useState("")
  const [date, setDate] = useState(today)
  const [note, setNote] = useState("")
  const [dateOpen, setDateOpen] = useState(false)
  const amountRef = useRef<HTMLInputElement>(null)
  const parsed = useMemo(() => parseMoneyInput(amount), [amount])
  const popup = usePopupExit(onClose)
  const tooMuch = parsed != null && parsed > party.amount
  const dateOk = /^\d{4}-\d{2}-\d{2}$/.test(date)

  useEffect(() => {
    const field = amountRef.current
    if (!field) return
    field.focus()
    field.select()
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      event.stopImmediatePropagation()
      if (dateOpen) return
      popup.finish()
    }
    document.addEventListener("keydown", onKey, true)
    return () => document.removeEventListener("keydown", onKey, true)
  }, [popup.finish, dateOpen])

  function submit(event: FormEvent) {
    event.preventDefault()
    if (parsed == null || parsed <= 0 || parsed > party.amount || !dateOk) return
    onSave({ amount: parsed, date, note: note.trim() })
  }

  return (
    <>
      <div className={popup.leaving ? "popup leaving" : "popup"} onMouseDown={popup.finish}>
        <form
          className={popup.leaving ? "picker-card leaving" : "picker-card"}
          onMouseDown={(event) => event.stopPropagation()}
          onSubmit={submit}
        >
          <h2>Add payment</h2>
          <p className="sheet-note">
            {party.name} · {formatMoney(party.amount)} left on this {kind === "debts" ? "debt" : "loan"}.
          </p>
          <label className="field-label">
            Amount
            <input
              ref={amountRef}
              className="popup-field"
              inputMode="decimal"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              placeholder="0.00"
            />
          </label>
          {tooMuch && <p className="storage-note">Can’t be more than what’s left.</p>}
          <label className="field-label">
            Date
            <button type="button" className="date-btn" onClick={() => setDateOpen(true)}>
              {formatMonthDay(date)}
            </button>
          </label>
          <label className="field-label">
            Note
            <textarea
              className="popup-field popup-note"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Optional"
              rows={3}
            />
          </label>
          <div className="picker-actions">
            <span />
            <div className="picker-actions-right">
              <button type="button" className="menu-btn" onClick={popup.finish}>Cancel</button>
              <button type="submit" className="save-btn" disabled={parsed == null || parsed <= 0 || tooMuch || !dateOk}>Save</button>
            </div>
          </div>
        </form>
      </div>
      {dateOpen && (
        <DateDialog
          label="Payment date"
          value={date}
          onClose={() => setDateOpen(false)}
          onSave={(iso) => {
            if (iso) setDate(iso)
            setDateOpen(false)
          }}
        />
      )}
    </>
  )
}

function PartySheet({
  kind,
  suggestedColor,
  onClose,
  onSave,
}: {
  kind: "debts" | "loans"
  suggestedColor: string
  onClose: () => void
  onSave: (party: Party) => void
}) {
  const [name, setName] = useState("")
  const [amount, setAmount] = useState("")
  const [started, setStarted] = useState(today)
  const [color, setColor] = useState(suggestedColor)
  const [colorOpen, setColorOpen] = useState(false)
  const [dateOpen, setDateOpen] = useState(false)
  const parsed = useMemo(() => parseMoneyInput(amount), [amount])
  const popup = usePopupExit(onClose)
  const title = kind === "debts" ? "Add debt" : "Add loan"
  const nameLabel = kind === "debts" ? "Who you owe" : "Who owes you"
  const startedOk = /^\d{4}-\d{2}-\d{2}$/.test(started)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      event.stopImmediatePropagation()
      if (colorOpen || dateOpen) return
      popup.finish()
    }
    document.addEventListener("keydown", onKey, true)
    return () => document.removeEventListener("keydown", onKey, true)
  }, [popup.finish, colorOpen, dateOpen])

  function submit(event: FormEvent) {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed || parsed == null || parsed <= 0 || !startedOk) return
    onSave({
      id: newId(),
      name: trimmed,
      amount: parsed,
      color,
      started,
      payments: [],
      archived: false,
      expanded: false,
    })
  }

  return (
    <>
      <div className={popup.leaving ? "popup leaving" : "popup"} onMouseDown={popup.finish}>
        <form
          className={popup.leaving ? "picker-card leaving" : "picker-card"}
          onMouseDown={(event) => event.stopPropagation()}
          onSubmit={submit}
        >
          <h2>{title}</h2>
          <label className="field-label">
            {nameLabel}
            <input
              className="popup-field"
              autoFocus
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Name"
            />
          </label>
          <label className="field-label">
            Amount
            <input
              className="popup-field"
              inputMode="decimal"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              placeholder="0.00"
            />
          </label>
          <label className="field-label">
            Started
            <button type="button" className="date-btn" onClick={() => setDateOpen(true)}>
              {formatMonthDayYear(started)}
            </button>
          </label>
          <div className="color-row">
            <span>Color</span>
            <button
              type="button"
              className="swatch-btn"
              style={{ background: color }}
              aria-label="Choose color"
              onClick={() => setColorOpen(true)}
            />
          </div>
          <div className="picker-actions">
            <span />
            <div className="picker-actions-right">
              <button type="button" className="menu-btn" onClick={popup.finish}>Cancel</button>
              <button
                type="submit"
                className="save-btn"
                disabled={!name.trim() || parsed == null || parsed <= 0 || !startedOk}
              >
                Save
              </button>
            </div>
          </div>
        </form>
      </div>
      {colorOpen && (
        <ColorDialog
          label="Color"
          value={color}
          onClose={() => setColorOpen(false)}
          onSave={(hex) => {
            setColor(hex)
            setColorOpen(false)
          }}
        />
      )}
      {dateOpen && (
        <DateDialog
          label="Started"
          value={started}
          onClose={() => setDateOpen(false)}
          onSave={(iso) => {
            if (iso) setStarted(iso)
            setDateOpen(false)
          }}
        />
      )}
    </>
  )
}
