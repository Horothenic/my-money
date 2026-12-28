import { downloadDriveText, driveFetch, googleClientId } from "./drive"
import { emptyFamily, parseFamily, serializeFamily, type FamilyDocument } from "./family"
import type { EntryAuthor } from "./model"

const FAMILY_FILE_NAME = "my-money-family.json"
/** Different from the personal file's key, so the personal lookup never picks up the shared file. */
const FAMILY_APP_KEY = "my-money-family"
const FILES = "https://www.googleapis.com/drive/v3/files"
const UPLOAD = "https://www.googleapis.com/upload/drive/v3/files"

export type FamilyLink = { id: string; name: string; owned: boolean }
export type FamilyMember = { id: string; email: string; name: string; role: string }

type DriveFile = { id?: string; name?: string; trashed?: boolean; ownedByMe?: boolean }

export async function fetchMe(token: string): Promise<EntryAuthor> {
  const response = await driveFetch("https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress)", token)
  const data = (await response.json()) as { user?: { displayName?: string; emailAddress?: string } }
  const email = data.user?.emailAddress ?? ""
  return { email, name: data.user?.displayName || email }
}

/** Finds a family file this account already opened with the app. A shared one wins over one's own. */
export async function findFamilyFile(token: string): Promise<FamilyLink | null> {
  const query = `trashed = false and appProperties has { key='app' and value='${FAMILY_APP_KEY}' }`
  const url = `${FILES}?spaces=drive&pageSize=20&orderBy=${encodeURIComponent("modifiedTime desc")}&fields=files(id,name,ownedByMe)&q=${encodeURIComponent(query)}`
  const data = (await (await driveFetch(url, token)).json()) as { files?: DriveFile[] }
  const files = (data.files ?? []).flatMap((file) => toLink(file) ?? [])
  return files.find((file) => !file.owned) ?? files[0] ?? null
}

export async function getFamilyFile(token: string, id: string): Promise<FamilyLink> {
  const response = await driveFetch(`${FILES}/${encodeURIComponent(id)}?fields=id,name,trashed,ownedByMe`, token)
  const file = (await response.json()) as DriveFile
  const link = toLink(file)
  if (!link || file.trashed) throw new Error("missing")
  return link
}

export async function createFamilyFile(token: string): Promise<FamilyLink> {
  const boundary = "my-money-family-boundary"
  const metadata = {
    name: FAMILY_FILE_NAME,
    mimeType: "application/json",
    // Only the owner decides who gets in.
    writersCanShare: false,
    appProperties: { app: FAMILY_APP_KEY },
  }
  const body = [
    `--${boundary}`,
    "Content-Type: application/json; charset=UTF-8",
    "",
    JSON.stringify(metadata),
    `--${boundary}`,
    "Content-Type: application/json",
    "",
    serializeFamily(emptyFamily()),
    `--${boundary}--`,
    "",
  ].join("\r\n")
  const response = await driveFetch(`${UPLOAD}?uploadType=multipart&fields=id,name,ownedByMe`, token, {
    method: "POST",
    headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
    body,
  })
  const link = toLink((await response.json()) as DriveFile)
  if (!link) throw new Error("network")
  return link
}

export async function readFamily(token: string, id: string): Promise<FamilyDocument> {
  const doc = parseFamily(await downloadDriveText(token, id))
  if (!doc) throw new Error("invalid")
  return doc
}

export async function writeFamily(token: string, id: string, doc: FamilyDocument): Promise<void> {
  await driveFetch(`${UPLOAD}/${encodeURIComponent(id)}?uploadType=media`, token, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: serializeFamily(doc),
  })
}

export async function listMembers(token: string, id: string): Promise<FamilyMember[]> {
  const response = await driveFetch(
    `${FILES}/${encodeURIComponent(id)}/permissions?fields=permissions(id,type,role,emailAddress,displayName)`,
    token,
  )
  const data = (await response.json()) as {
    permissions?: Array<{ id?: string; type?: string; role?: string; emailAddress?: string; displayName?: string }>
  }
  return (data.permissions ?? []).flatMap((item) =>
    item.id && item.type === "user" && item.emailAddress
      ? [{ id: item.id, email: item.emailAddress, name: item.displayName || item.emailAddress, role: item.role ?? "" }]
      : [],
  )
}

export async function inviteMember(token: string, id: string, email: string): Promise<void> {
  const message = `Join our family budget in My Money: ${familyInviteUrl(id)}\n\nSign in with Google Drive in Settings, then tap "Join family budget" and pick this file.`
  await driveFetch(
    `${FILES}/${encodeURIComponent(id)}/permissions?sendNotificationEmail=true&emailMessage=${encodeURIComponent(message)}&fields=id`,
    token,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "user", role: "writer", emailAddress: email }),
    },
  )
}

export async function removeMember(token: string, id: string, permissionId: string): Promise<void> {
  await driveFetch(`${FILES}/${encodeURIComponent(id)}/permissions/${encodeURIComponent(permissionId)}`, token, {
    method: "DELETE",
  })
}

export function familyInviteUrl(id: string): string {
  return `${window.location.origin}/?family=${encodeURIComponent(id)}`
}

type PickerView = {
  setFileIds: (ids: string) => PickerView
  setMimeTypes: (types: string) => PickerView
  setMode: (mode: string) => PickerView
  setOwnedByMe: (owned: boolean) => PickerView
  setIncludeFolders: (include: boolean) => PickerView
}
type PickerBuilder = {
  addView: (view: PickerView) => PickerBuilder
  setOAuthToken: (token: string) => PickerBuilder
  setAppId: (id: string) => PickerBuilder
  setDeveloperKey: (key: string) => PickerBuilder
  setCallback: (callback: (data: { action?: string; docs?: Array<{ id?: string }> }) => void) => PickerBuilder
  build: () => { setVisible: (visible: boolean) => void; dispose: () => void }
}
type PickerApi = {
  DocsView: new (viewId?: string) => PickerView
  DocsViewMode: { LIST: string }
  ViewId: { DOCS: string }
  PickerBuilder: new () => PickerBuilder
}

let pickerPromise: Promise<PickerApi> | null = null

function loadPicker(): Promise<PickerApi> {
  if (pickerPromise) return pickerPromise
  pickerPromise = new Promise<PickerApi>((resolve, reject) => {
    const script = document.createElement("script")
    script.src = "https://apis.google.com/js/api.js"
    script.async = true
    script.onerror = () => reject(new Error("network"))
    script.onload = () => {
      const { gapi } = window as unknown as {
        gapi: { load: (name: string, options: { callback: () => void; onerror: () => void }) => void }
      }
      gapi.load("picker", {
        callback: () => resolve((window.google as unknown as { picker: PickerApi }).picker),
        onerror: () => reject(new Error("network")),
      })
    }
    document.head.appendChild(script)
  })
  pickerPromise.catch(() => {
    pickerPromise = null
  })
  return pickerPromise
}

/**
 * With `drive.file`, a file someone else shared stays invisible until the user picks it here.
 * Resolves to null when the user closes the picker.
 */
export async function pickFamilyFile(token: string, invitedId: string | null): Promise<string | null> {
  const picker = await loadPicker()
  return new Promise((resolve) => {
    const bar = document.createElement("div")
    bar.className = "family-picker-bar"
    const label = document.createElement("span")
    label.textContent = `Pick ${FAMILY_FILE_NAME}`
    const cancel = document.createElement("button")
    cancel.type = "button"
    cancel.className = "menu-btn"
    cancel.textContent = "Cancel"
    bar.append(label, cancel)
    const finish = (id: string | null) => {
      bar.remove()
      dialog.dispose()
      resolve(id)
    }
    cancel.addEventListener("click", () => finish(null))
    const view = () =>
      new picker.DocsView(picker.ViewId.DOCS).setMode(picker.DocsViewMode.LIST).setIncludeFolders(false)
    let builder = new picker.PickerBuilder()
      .setOAuthToken(token)
      // The Cloud project number, which is how Drive ties the picked file to this app.
      .setAppId(googleClientId().split("-")[0])
    if (invitedId) builder = builder.addView(view().setFileIds(invitedId))
    builder = builder.addView(view().setOwnedByMe(false).setMimeTypes("application/json"))
    const key = import.meta.env.VITE_GOOGLE_API_KEY?.trim()
    if (key) builder = builder.setDeveloperKey(key)
    const dialog = builder
      .setCallback((data) => {
        if (data.action !== "picked" && data.action !== "cancel") return
        finish(data.action === "picked" ? (data.docs?.[0]?.id ?? null) : null)
      })
      .build()
    document.body.append(bar)
    dialog.setVisible(true)
  })
}

function toLink(file: DriveFile): FamilyLink | null {
  return file.id ? { id: file.id, name: file.name || FAMILY_FILE_NAME, owned: file.ownedByMe === true } : null
}
