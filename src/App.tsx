import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type PointerEvent as ReactPointerEvent } from "react"
import { emptyMoneyDocument, moneyDocumentFromState, serializeMoney, type MoneyDocument } from "./document"
import {
  claimDriveSessionFromUrl,
  clearDriveToken,
  currentDriveToken,
  driveConfigured,
  driveErrorMessage,
  driveNeedsSignIn,
  driveSignInCancelled,
  driveTokenForSave,
  ensureDriveToken,
  loadGoogleIdentity,
  openDriveMoney,
  requestDriveToken,
  uploadDriveFile,
  type DriveSync,
} from "./drive"
import { CloseIcon, GearIcon, ListIcon, PlusIcon, SettingsIcon } from "./Icons"
import { Logo } from "./Logo"
import {
  loadCategories,
  loadDebts,
  loadDriveBase,
  loadDriveFile,
  loadEntries,
  loadLoans,
  loadSource,
  saveCategories,
  saveDebts,
  saveDriveBase,
  saveDriveFile,
  saveDriveSynced,
  saveEntries,
  saveLoans,
  saveSource,
  type SourceId,
  type StoredDriveFile,
} from "./localStore"
import { MonthDash } from "./MonthDash"
import {
  entriesInMonth,
  filterEntries,
  formatEntryDay,
  formatMoney,
  formatMonthDay,
  formatMonthYear,
  formatToolbarDate,
  groupEntriesByDate,
  isoDate,
  newId,
  nextCategoryColor,
  nextPartyColor,
  paneLabel,
  panes,
  parseMoneyInput,
  sidePanes,
  spentByCategory,
  totalLimit,
  totalPartyAmount,
  totalSpent,
  type Category,
  type Entry,
  type Pane,
  type Party,
  type SidePane,
} from "./model"
import { moneyStat, PieDash } from "./PieDash"
import { ColorDialog } from "./Pickers"
import { usePopupExit } from "./popupExit"
import { Settings } from "./Settings"
import { rememberTheme, storedTheme, type ThemeName } from "./theme"

const PANE_KEY = "my-money-pane"
const SIDE_KEY = "my-money-side"
const WIDTH_KEY = "my-money-budget-width"
const today = isoDate(new Date())
const toolbarDate = formatToolbarDate(new Date())
const monthLabel = formatMonthYear(new Date())

function storedPane(): Pane {
  try {
    const value = localStorage.getItem(PANE_KEY)
    if (value === "budget" || value === "debts" || value === "loans") return value
    if (value === "flow") return "budget"
  } catch {
    /* Storage can be blocked in a private window. */
  }
  return "budget"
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
  return "debts"
}

function storedBudgetWidth(): number {
  try {
    const raw = localStorage.getItem(WIDTH_KEY)
    const value = Number(raw)
    if (raw && Number.isFinite(value)) return Math.round(Math.min(Math.max(value, 280), 1600))
  } catch {
    /* Storage can be blocked in a private window. */
  }
  return 480
}

function rememberBudgetWidth(width: number) {
  try {
    localStorage.setItem(WIDTH_KEY, String(width))
  } catch {
    /* Storage can be blocked in a private window. */
  }
}

export function App() {
  const [pane, setPane] = useState<Pane>(storedPane)
  const [side, setSide] = useState<SidePane>(storedSide)
  const [theme, setTheme] = useState<ThemeName>(storedTheme)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [budgetSettingsOpen, setBudgetSettingsOpen] = useState(false)
  const [entriesOpen, setEntriesOpen] = useState(false)
  const [partySettingsOpen, setPartySettingsOpen] = useState(false)
  const [addingParty, setAddingParty] = useState(false)
  const [categories, setCategories] = useState<Category[]>(loadCategories)
  const [entries, setEntries] = useState<Entry[]>(loadEntries)
  const [debts, setDebts] = useState<Party[]>(loadDebts)
  const [loans, setLoans] = useState<Party[]>(loadLoans)
  const [source, setSource] = useState<SourceId>(loadSource)
  const [driveFileName, setDriveFileName] = useState<string | null>(() => loadDriveFile()?.name ?? null)
  const [connectingDrive, setConnectingDrive] = useState(false)
  const [driveNote, setDriveNote] = useState("")
  const [driveBanner, setDriveBanner] = useState<{ kind: "conflict" | "signin" | "error"; message: string } | null>(null)
  const [spendCategoryId, setSpendCategoryId] = useState<string | null>(null)
  const [budgetWidth, setBudgetWidth] = useState(storedBudgetWidth)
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

  function applyDocument(doc: MoneyDocument) {
    skipNextUpload.current = true
    setCategories(doc.categories)
    setEntries(doc.entries)
    setDebts(doc.debts)
    setLoans(doc.loans)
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
    if (sourceRef.current !== "drive") return
    if (conflictRef.current && !manual) return
    try {
      const token = await ensureDriveToken(retrySignIn)
      if (!token || sourceRef.current !== "drive") {
        if (!token && retrySignIn) {
          setDriveBanner({ kind: "signin", message: "Sign in to Google Drive to update this budget." })
        }
        return
      }
      const doc = moneyDocumentFromState({
        categories: loadCategories(),
        entries: loadEntries(),
        debts: loadDebts(),
        loans: loadLoans(),
      })
      const sync = await openDriveMoney(token, doc, driveFileRef.current, driveBaseRef.current)
      if (sourceRef.current !== "drive" || conflictRef.current) return
      applyDriveSync(sync, doc)
    } catch (error) {
      if (driveNeedsSignIn(error)) {
        clearDriveToken()
        if (retrySignIn || manual) setDriveBanner({ kind: "signin", message: "Sign in to Google Drive to update this budget." })
      } else if ((manual || retrySignIn) && currentDriveToken()) {
        setDriveBanner({ kind: "error", message: driveErrorMessage(error, "Could not update from Google Drive.") })
      }
    }
  }

  useEffect(() => {
    claimDriveSessionFromUrl()
    if (driveConfigured()) void loadGoogleIdentity().catch(() => undefined)
    if (loadSource() !== "drive") return
    const gen = ++connectGen.current
    void (async () => {
      const token = await ensureDriveToken(true)
      if (connectGen.current !== gen || sourceRef.current !== "drive") return
      if (!token) {
        setDriveBanner({ kind: "signin", message: "Sign in to Google Drive to update this budget." })
        return
      }
      try {
        const doc = moneyDocumentFromState({
          categories: loadCategories(),
          entries: loadEntries(),
          debts: loadDebts(),
          loans: loadLoans(),
        })
        const sync = await openDriveMoney(token, doc, driveFileRef.current, driveBaseRef.current)
        if (connectGen.current !== gen || sourceRef.current !== "drive") return
        applyDriveSync(sync, doc)
      } catch (error) {
        if (driveNeedsSignIn(error)) {
          clearDriveToken()
          setDriveBanner({ kind: "signin", message: "Sign in to Google Drive to update this budget." })
        }
      }
    })()
  }, [])

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== "visible") return
      if (sourceRef.current !== "drive") return
      void pullFromDrive({ retrySignIn: true })
    }
    document.addEventListener("visibilitychange", onVisible)
    window.addEventListener("focus", onVisible)
    return () => {
      document.removeEventListener("visibilitychange", onVisible)
      window.removeEventListener("focus", onVisible)
    }
  }, [])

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
        if (!token || saveGen.current !== gen || sourceRef.current !== "drive") return
        const doc = moneyDocumentFromState({ categories, entries, debts, loans })
        const text = serializeMoney(doc)
        try {
          await uploadDriveFile(token, link.id, doc)
          if (saveGen.current !== gen || sourceRef.current !== "drive") return
          driveBaseRef.current = text
          saveDriveSynced(doc, link, text)
          setDriveBanner(null)
        } catch (error) {
          if (driveNeedsSignIn(error)) {
            clearDriveToken()
            setDriveBanner({ kind: "signin", message: "Sign in to Google Drive to save changes." })
          } else {
            setDriveBanner({ kind: "error", message: driveErrorMessage(error, "Could not save to Google Drive.") })
          }
        }
      })()
    }, 700)
    return () => window.clearTimeout(timer)
  }, [categories, entries, debts, loans, source])

  async function connectDrive() {
    if (!driveConfigured()) {
      setDriveNote("Google Drive is not configured for this build.")
      return
    }
    setConnectingDrive(true)
    setDriveNote("")
    const gen = ++connectGen.current
    try {
      const token = await requestDriveToken("select_account")
      if (connectGen.current !== gen) return
      // First Drive connect starts empty so demo/browser data is not pushed up.
      // If Drive already has my-money.json, that file wins via sync.
      const doc = emptyMoneyDocument()
      const sync = await openDriveMoney(token, doc, null, null)
      if (connectGen.current !== gen) return
      sourceRef.current = "drive"
      setSource("drive")
      saveSource("drive")
      applyDriveSync(sync, doc)
      if (sync.kind === "in-sync") applyDocument(doc)
      setSettingsOpen(false)
    } catch (error) {
      if (!driveSignInCancelled(error)) {
        setDriveNote(driveErrorMessage(error, "Could not connect Google Drive."))
      }
    } finally {
      setConnectingDrive(false)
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

  function signOutDrive() {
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
    const doc = moneyDocumentFromState({ categories, entries, debts, loans })
    if (!link) return
    try {
      const token = await driveTokenForSave()
      if (!token) throw new Error("auth")
      await uploadDriveFile(token, link.id, doc)
      const base = serializeMoney(doc)
      driveBaseRef.current = base
      conflictRef.current = false
      pendingDriveDoc.current = null
      saveDriveSynced(doc, link, base)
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
    driveBaseRef.current = base
    conflictRef.current = false
    pendingDriveDoc.current = null
    applyDocument(pending)
    saveDriveSynced(pending, link, base)
    setDriveBanner(null)
  }

  function choosePane(next: Pane) {
    setPane(next)
    setBudgetSettingsOpen(false)
    setEntriesOpen(false)
    setPartySettingsOpen(false)
    setAddingParty(false)
    if (next === "debts" || next === "loans") setSide(next)
  }

  function chooseSide(next: SidePane) {
    setSide(next)
    setPane(next)
    setPartySettingsOpen(false)
    setAddingParty(false)
  }

  function startResize(event: ReactPointerEvent<HTMLDivElement>) {
    const columns = columnsRef.current
    if (!columns) return
    event.preventDefault()
    const originX = event.clientX
    const originWidth = columns.querySelector(".pane-budget")?.getBoundingClientRect().width ?? budgetWidth
    let next = originWidth
    setDragging(true)
    document.body.style.cursor = "col-resize"
    document.body.style.userSelect = "none"
    const move = (ev: PointerEvent) => {
      const total = columns.getBoundingClientRect().width
      next = Math.round(Math.min(Math.max(originWidth + ev.clientX - originX, 280), total - 280))
      setBudgetWidth(next)
    }
    const stop = () => {
      setDragging(false)
      document.body.style.cursor = ""
      document.body.style.userSelect = ""
      rememberBudgetWidth(next)
      document.removeEventListener("pointermove", move)
      document.removeEventListener("pointerup", stop)
    }
    document.addEventListener("pointermove", move)
    document.addEventListener("pointerup", stop)
  }

  const spendCategory = categories.find((category) => category.id === spendCategoryId) ?? null
  const sideParties = side === "debts" ? debts : loans
  const setSideParties = side === "debts" ? setDebts : setLoans

  return (
    <div className="app" data-pane={pane}>
      <header className="toolbar">
        <Logo />
        <span className="name">My Money</span>
        <span className="vdiv" />
        <span className="toolbar-date long">{toolbarDate}</span>
        <span className="toolbar-date short">{formatMonthDay(today)}</span>
        <div className="toolbar-actions">
          <button
            type="button"
            className="menu-btn icon-btn"
            aria-label="Settings"
            onClick={() => {
              setBudgetSettingsOpen(false)
              setEntriesOpen(false)
              setPartySettingsOpen(false)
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

      <div className="columns" ref={columnsRef} style={{ "--budget-width": `${budgetWidth}px` } as CSSProperties}>
        <BudgetPane
          monthLabel={monthLabel}
          categories={categories}
          entries={entries}
          onOpenEntries={() => {
            setBudgetSettingsOpen(false)
            setEntriesOpen(true)
          }}
          onOpenSettings={() => {
            setEntriesOpen(false)
            setBudgetSettingsOpen(true)
          }}
          onPickCategory={(id) => setSpendCategoryId(id)}
        />

        <div
          className={dragging ? "splitter dragging" : "splitter"}
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize Budget"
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
              onOpenSettings={() => setPartySettingsOpen(true)}
            />
          </div>
          <button
            type="button"
            className="fab"
            aria-label={side === "debts" ? "Add debt" : "Add loan"}
            onClick={() => setAddingParty(true)}
          >
            <PlusIcon />
          </button>
        </section>
      </div>

      {spendCategory && (
        <SpendSheet
          category={spendCategory}
          onClose={() => setSpendCategoryId(null)}
          onSave={(amount, note) => {
            setEntries((current) => [
              {
                id: newId(),
                categoryId: spendCategory.id,
                amount,
                date: today,
                note,
              },
              ...current,
            ])
            setSpendCategoryId(null)
          }}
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

      {entriesOpen && (
        <EntriesRegister
          monthLabel={monthLabel}
          categories={categories}
          entries={entries}
          onClose={() => setEntriesOpen(false)}
        />
      )}

      {budgetSettingsOpen && (
        <BudgetSettings
          categories={categories}
          entries={entries}
          onChange={setCategories}
          onRemove={(id) => {
            setCategories((current) => current.filter((item) => item.id !== id))
            setEntries((current) => current.filter((item) => item.categoryId !== id))
          }}
          onClose={() => setBudgetSettingsOpen(false)}
        />
      )}

      {partySettingsOpen && (
        <PartySettings
          kind={side}
          parties={sideParties}
          onChange={setSideParties}
          onRemove={(id) => setSideParties((current) => current.filter((item) => item.id !== id))}
          onClose={() => setPartySettingsOpen(false)}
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
          onSignOut={signOutDrive}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  )
}

function BudgetPane({
  monthLabel,
  categories,
  entries,
  onOpenEntries,
  onOpenSettings,
  onPickCategory,
}: {
  monthLabel: string
  categories: Category[]
  entries: Entry[]
  onOpenEntries: () => void
  onOpenSettings: () => void
  onPickCategory: (id: string) => void
}) {
  const spent = totalSpent(entries)
  const limit = totalLimit(categories)

  return (
    <section className="pane pane-budget">
      <div className="pane-scroll">
        <div className="pane-toolbar">
          <div>
            <p className="eyebrow">{monthLabel}</p>
            <h1>Budget</h1>
          </div>
          <div className="pane-actions">
            <button type="button" className="icon-btn" aria-label="Spending register" onClick={onOpenEntries}>
              <ListIcon />
            </button>
            <button type="button" className="icon-btn" aria-label="Budget settings" onClick={onOpenSettings}>
              <GearIcon />
            </button>
          </div>
        </div>

        <MonthDash categories={categories} entries={entries} spent={spent} limit={limit} />

        <p className="lede">Tap a category to log what you spent.</p>

        {categories.length === 0 ? (
          <div className="empty">
            <p>No categories yet.</p>
            <p className="hint">Open Budget settings to add a few.</p>
          </div>
        ) : (
          <ul className="category-list">
            {categories.map((category) => {
              const used = spentByCategory(entries, category.id)
              const hasLimit = category.limit > 0
              const over = hasLimit && used > category.limit
              const overAmount = over ? used - category.limit : 0
              const withinPct = over
                ? Math.max(8, Math.round((category.limit / used) * 100))
                : hasLimit
                  ? Math.min(100, Math.round((used / category.limit) * 100))
                  : 0
              const overPct = over ? Math.max(0, 100 - withinPct) : 0
              const amountLabel = !hasLimit
                ? formatMoney(used)
                : over
                  ? `${formatMoney(used)} / ${formatMoney(category.limit)} · ${formatMoney(overAmount)} over`
                  : `${formatMoney(used)} / ${formatMoney(category.limit)}`
              return (
                <li key={category.id}>
                  <button
                    type="button"
                    className={`category-card${over ? " over" : ""}`}
                    style={{ "--cat": category.color } as CSSProperties}
                    onClick={() => onPickCategory(category.id)}
                  >
                    <span className="marker" style={{ background: category.color }} aria-hidden="true" />
                    <span className="category-body">
                      <span className="category-main">
                        <span className="cat">{category.name}</span>
                        <span className={`amt${over ? " over" : ""}`}>{amountLabel}</span>
                      </span>
                      <span className={`bar${over ? " over" : ""}`} aria-hidden="true">
                        <i className="bar-fill" style={{ width: `${withinPct}%` }} />
                        {over ? <i className="bar-over" style={{ width: `${overPct}%` }} /> : null}
                      </span>
                    </span>
                    <span className="category-add" aria-hidden="true">
                      <svg viewBox="0 0 16 16" width="20" height="20">
                        <path d="M8 3.5 V12.5 M3.5 8 H12.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                      </svg>
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </section>
  )
}

function PartyPane({
  kind,
  parties,
  onOpenSettings,
}: {
  kind: "debts" | "loans"
  parties: Party[]
  onOpenSettings: () => void
}) {
  const total = totalPartyAmount(parties)
  const title = kind === "debts" ? "Debts" : "Loans"
  const lede = kind === "debts" ? "Who you owe, and how much is left." : "Who owes you, and how much is left."
  const emptyLabel = kind === "debts" ? "No debts yet." : "No loans yet."
  const totalLabel = kind === "debts" ? "You owe" : "Owed to you"

  return (
    <div className="pane-body">
      <div className="pane-toolbar">
        <div className="pane-intro">
          <h1 className="phone-only-title">{title}</h1>
          <p className="lede">{lede}</p>
        </div>
        <button type="button" className="icon-btn" aria-label={`${title} settings`} onClick={onOpenSettings}>
          <GearIcon />
        </button>
      </div>

      <PieDash
        label={title}
        slices={parties
          .filter((party) => party.amount > 0)
          .map((party) => ({ id: party.id, label: party.name, value: party.amount, color: party.color }))}
        stats={[
          moneyStat(totalLabel, total),
          { label: "People", value: String(parties.length) },
        ]}
      />

      {parties.length === 0 ? (
        <div className="empty">
          <p>{emptyLabel}</p>
        </div>
      ) : (
        <ul className="category-list">
          {parties.map((party) => (
            <li key={party.id}>
              <div className="party-card">
                <span className="marker" style={{ background: party.color }} aria-hidden="true" />
                <div className="category-body">
                  <div className="category-main">
                    <span className="cat">{party.name}</span>
                    <span className="amt">{formatMoney(party.amount)}</span>
                  </div>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function EntriesRegister({
  monthLabel,
  categories,
  entries,
  onClose,
}: {
  monthLabel: string
  categories: Category[]
  entries: Entry[]
  onClose: () => void
}) {
  const [categoryId, setCategoryId] = useState<string | null>(null)
  const [todayOnly, setTodayOnly] = useState(false)
  const byId = useMemo(() => new Map(categories.map((category) => [category.id, category])), [categories])
  const monthEntries = useMemo(() => entriesInMonth(entries), [entries])
  const visible = useMemo(
    () => filterEntries(monthEntries, { categoryId, todayOnly, today }),
    [monthEntries, categoryId, todayOnly],
  )
  const groups = useMemo(() => groupEntriesByDate(visible), [visible])
  const filteredTotal = totalSpent(visible)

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
          {categories.map((category) => (
            <button
              key={category.id}
              type="button"
              className={categoryId === category.id ? "filter-chip on" : "filter-chip"}
              onClick={() => setCategoryId(category.id)}
            >
              <i className="chip-dot" style={{ background: category.color }} aria-hidden="true" />
              {category.name}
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
                      <li key={entry.id} className="entry-row">
                        <span
                          className="marker"
                          style={{ background: category?.color ?? "#8B949E" }}
                          aria-hidden="true"
                        />
                        <div className="entry-copy">
                          <strong>{category?.name ?? "Removed category"}</strong>
                          {entry.note ? <span className="entry-note">{entry.note}</span> : null}
                        </div>
                        <span className="amt">{formatMoney(entry.amount)}</span>
                      </li>
                    )
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function BudgetSettings({
  categories,
  entries,
  onChange,
  onRemove,
  onClose,
}: {
  categories: Category[]
  entries: Entry[]
  onChange: (categories: Category[]) => void
  onRemove: (id: string) => void
  onClose: () => void
}) {
  const [draftName, setDraftName] = useState("")
  const [draftLimit, setDraftLimit] = useState("")
  const [draftColor, setDraftColor] = useState(() => nextCategoryColor(categories))
  const [colorEdit, setColorEdit] = useState<{ id: string | "draft"; label: string; value: string } | null>(null)
  const [pendingRemove, setPendingRemove] = useState<Category | null>(null)

  function addCategory(event: FormEvent) {
    event.preventDefault()
    const name = draftName.trim()
    if (!name) return
    const parsed = parseMoneyInput(draftLimit)
    const next = [...categories, { id: newId(), name, limit: parsed ?? 0, color: draftColor }]
    onChange(next)
    setDraftName("")
    setDraftLimit("")
    setDraftColor(nextCategoryColor(next))
  }

  const pendingEntryCount = pendingRemove
    ? entries.filter((entry) => entry.categoryId === pendingRemove.id).length
    : 0

  return (
    <div className="settings">
      <header className="toolbar">
        <strong className="settings-title">Budget settings</strong>
        <button type="button" className="settings-close" aria-label="Close" onClick={onClose}>
          <CloseIcon />
        </button>
      </header>
      <div className="settings-body">
        <p className="settings-label">Categories</p>
        <div className="settings-card">
          {categories.length === 0 && (
            <div className="settings-row">
              <span className="opt-sub">No categories yet</span>
            </div>
          )}
          {categories.map((category) => (
            <div className="settings-row category-settings-row" key={category.id}>
              <button
                type="button"
                className="swatch-btn"
                style={{ background: category.color }}
                aria-label={`${category.name} color`}
                onClick={() => setColorEdit({ id: category.id, label: `${category.name} color`, value: category.color })}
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
                placeholder="Limit"
                value={category.limit ? (category.limit / 100).toString() : ""}
                aria-label={`${category.name} monthly limit`}
                onChange={(event) => {
                  const parsed = parseMoneyInput(event.target.value)
                  onChange(categories.map((item) => (item.id === category.id ? { ...item, limit: parsed ?? 0 } : item)))
                }}
              />
              <button
                type="button"
                className="remove-btn"
                aria-label={`Remove ${category.name}`}
                onClick={() => setPendingRemove(category)}
              >
                Remove
              </button>
            </div>
          ))}
        </div>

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
      </div>

      {colorEdit && (
        <ColorDialog
          label={colorEdit.label}
          value={colorEdit.value}
          onClose={() => setColorEdit(null)}
          onSave={(hex) => {
            if (colorEdit.id === "draft") setDraftColor(hex)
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
    </div>
  )
}

function PartySettings({
  kind,
  parties,
  onChange,
  onRemove,
  onClose,
}: {
  kind: "debts" | "loans"
  parties: Party[]
  onChange: (parties: Party[]) => void
  onRemove: (id: string) => void
  onClose: () => void
}) {
  const [colorEdit, setColorEdit] = useState<{ id: string; label: string; value: string } | null>(null)
  const [pendingRemove, setPendingRemove] = useState<Party | null>(null)
  const title = kind === "debts" ? "Debts settings" : "Loans settings"
  const emptyLabel = kind === "debts" ? "No debts yet" : "No loans yet"
  const noun = kind === "debts" ? "debt" : "loan"

  return (
    <div className="settings">
      <header className="toolbar">
        <strong className="settings-title">{title}</strong>
        <button type="button" className="settings-close" aria-label="Close" onClick={onClose}>
          <CloseIcon />
        </button>
      </header>
      <div className="settings-body">
        <p className="settings-label">{kind === "debts" ? "Who you owe" : "Who owes you"}</p>
        <div className="settings-card">
          {parties.length === 0 && (
            <div className="settings-row">
              <span className="opt-sub">{emptyLabel}</span>
            </div>
          )}
          {parties.map((party) => (
            <div className="settings-row category-settings-row" key={party.id}>
              <button
                type="button"
                className="swatch-btn"
                style={{ background: party.color }}
                aria-label={`${party.name} color`}
                onClick={() => setColorEdit({ id: party.id, label: `${party.name} color`, value: party.color })}
              />
              <input
                className="cat-input"
                value={party.name}
                aria-label="Name"
                onChange={(event) =>
                  onChange(parties.map((item) => (item.id === party.id ? { ...item, name: event.target.value } : item)))
                }
              />
              <input
                className="limit-input"
                inputMode="decimal"
                placeholder="Amount"
                value={party.amount ? (party.amount / 100).toString() : ""}
                aria-label={`${party.name} amount`}
                onChange={(event) => {
                  const parsed = parseMoneyInput(event.target.value)
                  onChange(parties.map((item) => (item.id === party.id ? { ...item, amount: parsed ?? 0 } : item)))
                }}
              />
              <button
                type="button"
                className="remove-btn"
                aria-label={`Remove ${party.name}`}
                onClick={() => setPendingRemove(party)}
              >
                Remove
              </button>
            </div>
          ))}
        </div>
      </div>

      {colorEdit && (
        <ColorDialog
          label={colorEdit.label}
          value={colorEdit.value}
          onClose={() => setColorEdit(null)}
          onSave={(hex) => {
            onChange(parties.map((item) => (item.id === colorEdit.id ? { ...item, color: hex } : item)))
            setColorEdit(null)
          }}
        />
      )}

      {pendingRemove && (
        <ConfirmDialog
          title={`Remove this ${noun}?`}
          detail={`${pendingRemove.name} will be removed.`}
          confirmLabel="Remove"
          onCancel={() => setPendingRemove(null)}
          onConfirm={() => {
            onRemove(pendingRemove.id)
            setPendingRemove(null)
          }}
        />
      )}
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
    <div className={popup.leaving ? "picker leaving" : "picker"} onMouseDown={popup.finish}>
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

function SpendSheet({
  category,
  onClose,
  onSave,
}: {
  category: Category
  onClose: () => void
  onSave: (amount: number, note: string) => void
}) {
  const [amount, setAmount] = useState("")
  const [note, setNote] = useState("")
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
      popup.finish()
    }
    document.addEventListener("keydown", onKey, true)
    return () => document.removeEventListener("keydown", onKey, true)
  }, [popup.finish])

  function submit(event: FormEvent) {
    event.preventDefault()
    if (parsed == null || parsed <= 0) return
    onSave(parsed, note.trim())
  }

  return (
    <div className={popup.leaving ? "picker leaving" : "picker"} onMouseDown={popup.finish}>
      <form
        className={popup.leaving ? "picker-card leaving" : "picker-card"}
        onMouseDown={(event) => event.stopPropagation()}
        onSubmit={submit}
      >
        <h2>{category.name}</h2>
        <p className="sheet-note">How much did you spend?</p>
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
          <span />
          <div className="picker-actions-right">
            <button type="button" className="menu-btn" onClick={popup.finish}>Cancel</button>
            <button type="submit" className="save-btn" disabled={parsed == null || parsed <= 0}>Save</button>
          </div>
        </div>
      </form>
    </div>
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
  const [color, setColor] = useState(suggestedColor)
  const [colorOpen, setColorOpen] = useState(false)
  const parsed = useMemo(() => parseMoneyInput(amount), [amount])
  const popup = usePopupExit(onClose)
  const title = kind === "debts" ? "Add debt" : "Add loan"
  const nameLabel = kind === "debts" ? "Who you owe" : "Who owes you"

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      event.stopImmediatePropagation()
      if (colorOpen) return
      popup.finish()
    }
    document.addEventListener("keydown", onKey, true)
    return () => document.removeEventListener("keydown", onKey, true)
  }, [popup.finish, colorOpen])

  function submit(event: FormEvent) {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed || parsed == null || parsed <= 0) return
    onSave({ id: newId(), name: trimmed, amount: parsed, color })
  }

  return (
    <>
      <div className={popup.leaving ? "picker leaving" : "picker"} onMouseDown={popup.finish}>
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
              <button type="submit" className="save-btn" disabled={!name.trim() || parsed == null || parsed <= 0}>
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
    </>
  )
}
