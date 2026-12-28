import { useEffect, useMemo, useRef, useState } from "react"
import { driveErrorMessage, driveTokenForSave, ensureDriveToken } from "./drive"
import {
  editFamily,
  emptyFamily,
  mergeFamily,
  parseFamily,
  sameFamily,
  serializeFamily,
  visibleFamilyEntries,
  type FamilyDocument,
} from "./family"
import {
  createFamilyFile,
  fetchMe,
  findFamilyFile,
  getFamilyFile,
  inviteMember,
  listMembers,
  pickFamilyFile,
  readFamily,
  removeMember,
  writeFamily,
  type FamilyLink,
  type FamilyMember,
} from "./familyDrive"
import type { Category, Entry, EntryAuthor } from "./model"

const DOC_KEY = "my-money-family-doc"
const LINK_KEY = "my-money-family-file"
const ME_KEY = "my-money-family-me"
const DIRTY_KEY = "my-money-family-dirty"
/** Set after Disconnect, so the next sync does not quietly find the file and link it again. */
const OFF_KEY = "my-money-family-off"
const INVITE_KEY = "my-money-family-invite"
const SAVE_DELAY_MS = 700

export type Family = ReturnType<typeof useFamily>

/** The shared budget. It follows the Drive source: without Drive there is no Family. */
export function useFamily(active: boolean) {
  const [doc, setDoc] = useState<FamilyDocument>(() => parseFamily(read(DOC_KEY) ?? "") ?? emptyFamily())
  const [link, setLink] = useState<FamilyLink | null>(() => readJson<FamilyLink>(LINK_KEY))
  const [me, setMe] = useState<EntryAuthor | null>(() => readJson<EntryAuthor>(ME_KEY))
  const [invite, setInvite] = useState<string | null>(takeInvite)
  const [error, setError] = useState("")
  const docRef = useRef(doc)
  const linkRef = useRef(link)
  const activeRef = useRef(active)
  activeRef.current = active
  const edits = useRef(0)
  const checked = useRef(false)
  const running = useRef<Promise<boolean> | null>(null)
  const saveTimer = useRef(0)

  useEffect(() => () => window.clearTimeout(saveTimer.current), [])

  function keepDoc(next: FamilyDocument) {
    docRef.current = next
    setDoc(next)
    write(DOC_KEY, serializeFamily(next))
  }

  function edit(next: { categories?: Category[]; entries?: Entry[] }) {
    keepDoc(editFamily(docRef.current, next))
    edits.current += 1
    write(DIRTY_KEY, "1")
    window.clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(() => void saveNow(), SAVE_DELAY_MS)
  }

  /** A sync already in flight may have read the document before the last edit, so follow it with another. */
  async function saveNow(): Promise<boolean> {
    if (running.current) await running.current
    return sync({ retrySignIn: true, loud: true })
  }

  function adopt(next: FamilyLink) {
    if (linkRef.current?.id !== next.id) {
      keepDoc(emptyFamily())
      write(DIRTY_KEY, null)
    }
    linkRef.current = next
    setLink(next)
    write(LINK_KEY, JSON.stringify(next))
    write(OFF_KEY, null)
    write(INVITE_KEY, null)
    setInvite(null)
    setError("")
    checked.current = true
  }

  function sync(options: { retrySignIn?: boolean; loud?: boolean } = {}): Promise<boolean> {
    if (running.current) return running.current
    const run = syncOnce(options).finally(() => {
      running.current = null
    })
    running.current = run
    return run
  }

  async function syncOnce({ retrySignIn = false, loud = false }): Promise<boolean> {
    if (!activeRef.current) return false
    try {
      const token = await ensureDriveToken(retrySignIn)
      if (!token) throw new Error("auth")
      if (!linkRef.current) {
        // Another device of this account may already have joined: look once per launch.
        if (checked.current || read(OFF_KEY)) return true
        const found = await findFamilyFile(token)
        checked.current = true
        if (!found || linkRef.current || !activeRef.current) return true
        adopt(found)
      } else if (!checked.current || loud) {
        // A file in the trash still downloads, so ask for it explicitly now and then.
        await getFamilyFile(token, linkRef.current.id)
        checked.current = true
      }
      const id = linkRef.current?.id
      if (!id) return true
      void rememberMe(token)
      const remote = await readFamily(token, id)
      if (linkRef.current?.id !== id) return true
      const seen = edits.current
      const merged = mergeFamily(docRef.current, remote)
      if (!sameFamily(merged, docRef.current)) keepDoc(merged)
      if (!sameFamily(merged, remote)) await writeFamily(token, id, merged)
      if (linkRef.current?.id !== id) return true
      if (edits.current === seen) write(DIRTY_KEY, null)
      setError("")
      return true
    } catch (caught) {
      const reason = caught instanceof Error ? caught.message : ""
      // Losing the file always matters; a network blip during a background refresh does not.
      if (linkRef.current && (loud || reason === "missing" || reason === "invalid")) setError(familyError(caught))
      return false
    }
  }

  async function rememberMe(token: string) {
    if (readJson<EntryAuthor>(ME_KEY)) return
    try {
      const next = await fetchMe(token)
      write(ME_KEY, JSON.stringify(next))
      setMe(next)
    } catch {
      /* Entries just go unsigned until the next sync. */
    }
  }

  async function withToken<T>(work: (token: string) => Promise<T>): Promise<T> {
    const token = await driveTokenForSave()
    if (!token) throw new Error("auth")
    return work(token)
  }

  async function create() {
    await withToken(async (token) => {
      await rememberMe(token)
      adopt((await findFamilyFile(token)) ?? (await createFamilyFile(token)))
    })
    await saveNow()
  }

  /** Resolves to false when the user closes Google's picker. */
  async function join(): Promise<boolean> {
    const next = await withToken(async (token) => {
      await rememberMe(token)
      const known = await findFamilyFile(token)
      if (known && !known.owned && (!invite || known.id === invite)) return known
      const id = await pickFamilyFile(token, invite)
      if (!id) return null
      await readFamily(token, id)
      return getFamilyFile(token, id)
    })
    if (!next) return false
    adopt(next)
    await saveNow()
    return true
  }

  function forget() {
    window.clearTimeout(saveTimer.current)
    linkRef.current = null
    setLink(null)
    keepDoc(emptyFamily())
    setError("")
    write(LINK_KEY, null)
    write(DOC_KEY, null)
    write(DIRTY_KEY, null)
  }

  /** Tries to save pending changes first. False means some are still only on this device. */
  async function flush(): Promise<boolean> {
    if (!linkRef.current || !read(DIRTY_KEY)) return true
    window.clearTimeout(saveTimer.current)
    await saveNow()
    return !read(DIRTY_KEY)
  }

  const linked = active && link !== null
  const categories = useMemo<Category[]>(() => (linked ? doc.categories : []), [linked, doc])
  const entries = useMemo<Entry[]>(() => (linked ? visibleFamilyEntries(doc) : []), [linked, doc])

  return {
    linked,
    link,
    me,
    // The owner opening their own link has nothing to accept.
    invite: invite === link?.id ? null : invite,
    error: linked ? error : "",
    categories,
    entries,
    setCategories: (change: (current: Category[]) => Category[]) => edit({ categories: change(docRef.current.categories) }),
    setEntries: (change: (current: Entry[]) => Entry[]) => edit({ entries: change(docRef.current.entries) }),
    sync,
    create,
    join,
    flush,
    disconnect: () => {
      forget()
      write(OFF_KEY, "1")
    },
    signOut: () => {
      forget()
      setMe(null)
      checked.current = false
      write(ME_KEY, null)
      write(OFF_KEY, null)
    },
    /** A new Drive sign-in can be a different account. */
    accountChanged: () => {
      setMe(null)
      checked.current = false
      write(ME_KEY, null)
    },
    members: (): Promise<FamilyMember[]> =>
      withToken((token) => (linkRef.current ? listMembers(token, linkRef.current.id) : Promise.resolve([]))),
    inviteMember: (email: string) =>
      withToken(async (token) => {
        if (linkRef.current) await inviteMember(token, linkRef.current.id, email)
      }),
    removeMember: (permissionId: string) =>
      withToken(async (token) => {
        if (linkRef.current) await removeMember(token, linkRef.current.id, permissionId)
      }),
  }
}

export function familyError(error: unknown): string {
  const reason = error instanceof Error ? error.message : ""
  if (reason === "missing") return "The Family file is gone, or this account can no longer open it."
  if (reason === "forbidden") return "Google Drive blocked this request for the Family budget."
  if (reason === "invalid") return "That file is not a My Money family budget."
  if (reason === "rejected") return "Google did not accept that. Check the email address."
  return driveErrorMessage(error, "Could not sync the Family budget.")
}

function takeInvite(): string | null {
  const url = new URL(window.location.href)
  const id = url.searchParams.get("family")
  if (id !== null) {
    url.searchParams.delete("family")
    window.history.replaceState({}, "", url.toString())
    if (/^[\w-]{10,200}$/.test(id)) write(INVITE_KEY, id)
  }
  return read(INVITE_KEY)
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function readJson<T>(key: string): T | null {
  try {
    return JSON.parse(read(key) ?? "null") as T | null
  } catch {
    return null
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    /* Storage can be blocked in a private window. */
  }
}
