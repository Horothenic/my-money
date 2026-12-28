import { useEffect, useState, type FormEvent } from "react"
import { driveSignInCancelled } from "./drive"
import { familyInviteUrl, type FamilyMember } from "./familyDrive"
import { familyError, type Family } from "./useFamily"

type Note = { text: string; bad?: boolean }

/** Create, join and share the Family budget. */
export function FamilySettings({ family, driveOn }: { family: Family; driveOn: boolean }) {
  const [busy, setBusy] = useState("")
  const [note, setNote] = useState<Note | null>(null)
  const [members, setMembers] = useState<FamilyMember[]>([])
  const [email, setEmail] = useState("")
  /** The person or the budget waiting for a second tap. */
  const [confirming, setConfirming] = useState<string | null>(null)
  const { link, linked } = family
  const owned = linked && link?.owned === true

  useEffect(() => {
    if (!owned) return
    let current = true
    family.members().then(
      (list) => current && setMembers(list),
      () => undefined,
    )
    return () => {
      current = false
    }
  }, [owned, link?.id])

  async function run(name: string, work: () => Promise<Note | null>) {
    setBusy(name)
    setNote(null)
    setConfirming(null)
    try {
      setNote(await work())
    } catch (error) {
      if (!driveSignInCancelled(error)) setNote({ text: familyError(error), bad: true })
    } finally {
      setBusy("")
    }
  }

  function invite(event: FormEvent) {
    event.preventDefault()
    const address = email.trim()
    if (!address) return
    void run("invite", async () => {
      await family.inviteMember(address)
      setEmail("")
      setMembers(await family.members())
      return { text: `Invite sent to ${address}.` }
    })
  }

  function copyLink() {
    if (!link) return
    void run("copy", async () => {
      try {
        await navigator.clipboard.writeText(familyInviteUrl(link.id))
        return { text: "Link copied. It only works for people you invited." }
      } catch {
        return { text: familyInviteUrl(link.id) }
      }
    })
  }

  function disconnect() {
    void run("disconnect", async () => {
      if (!(await family.flush())) {
        return { text: "Some changes are not in Drive yet. Try again when you are online.", bad: true }
      }
      family.disconnect()
      return { text: "Family is off on this device. The file is still in Drive." }
    })
  }

  return (
    <>
      <p className="settings-label">Family budget</p>
      <div className="settings-card">
        <div className="family-card">
          {!driveOn ? (
            <p className="family-text">
              {family.invite
                ? "You have an invite. Choose Google Drive above to sign in, then join here."
                : "Choose Google Drive above to share a second budget with your family."}
            </p>
          ) : !linked ? (
            <>
              <p className="family-text">
                {family.invite
                  ? "You have an invite. Tap Join, then pick the shared file in Google’s window."
                  : "A second budget you share. Your personal budget, debts and loans stay private."}
              </p>
              <div className="family-actions">
                <button
                  type="button"
                  className={family.invite ? "save-btn" : "menu-btn"}
                  disabled={busy !== ""}
                  onClick={() =>
                    void run("join", async () => ((await family.join()) ? { text: "You are in. Family is in Budget now." } : null))
                  }
                >
                  {busy === "join" ? "Opening…" : "Join family budget"}
                </button>
                {!family.invite && (
                  <button
                    type="button"
                    className="save-btn"
                    disabled={busy !== ""}
                    onClick={() =>
                      void run("create", async () => {
                        await family.create()
                        return { text: "Family is in Budget now." }
                      })
                    }
                  >
                    {busy === "create" ? "Creating…" : "Create family budget"}
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              {owned ? (
                <>
                  {members.map((member) => (
                    <div className="family-member" key={member.id}>
                      <span>
                        <span className="source-name">{member.name}</span>
                        <span className="opt-sub">
                          {member.role === "owner" ? "Owner" : member.name === member.email ? "Can edit" : `${member.email} · Can edit`}
                        </span>
                      </span>
                      {member.role !== "owner" && (
                        <button
                          type="button"
                          className="text-danger"
                          disabled={busy !== ""}
                          onClick={() => {
                            if (confirming !== member.id) {
                              setConfirming(member.id)
                              return
                            }
                            void run("remove", async () => {
                              await family.removeMember(member.id)
                              setMembers(await family.members())
                              return { text: `${member.name} no longer has access.` }
                            })
                          }}
                        >
                          {confirming === member.id ? "Tap to confirm" : "Remove"}
                        </button>
                      )}
                    </div>
                  ))}
                  <form className="family-form" onSubmit={invite}>
                    <input
                      className="popup-field"
                      type="email"
                      autoCapitalize="none"
                      autoComplete="off"
                      placeholder="Their Google email"
                      aria-label="Email to invite"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                    />
                    <button type="submit" className="menu-btn on" disabled={busy !== "" || !email.trim()}>
                      {busy === "invite" ? "Sending…" : "Invite"}
                    </button>
                  </form>
                </>
              ) : (
                <p className="family-text">Shared with you. Changes here reach everyone in Family.</p>
              )}
              <div className="family-actions">
                {owned && (
                  <button type="button" className="menu-btn" disabled={busy !== ""} onClick={copyLink}>
                    Copy invite link
                  </button>
                )}
                <button
                  type="button"
                  className="text-danger"
                  disabled={busy !== ""}
                  onClick={() => (confirming === "disconnect" ? disconnect() : setConfirming("disconnect"))}
                >
                  {confirming === "disconnect" ? "Tap to turn off on this device" : "Turn off here"}
                </button>
              </div>
            </>
          )}
          <div aria-live="polite">{note && <p className={note.bad ? "family-note bad" : "family-note"}>{note.text}</p>}</div>
        </div>
      </div>
    </>
  )
}
