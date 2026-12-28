import { FamilySettings } from "./FamilySettings"
import { CloseIcon } from "./Icons"
import type { SourceId } from "./localStore"
import type { ThemeName } from "./theme"
import type { Family } from "./useFamily"

export function Settings({
  theme,
  onTheme,
  source,
  driveDetail,
  driveNote,
  connecting,
  onChooseBrowser,
  onConnectDrive,
  onSignOut,
  family,
  onClose,
}: {
  theme: ThemeName
  onTheme: (theme: ThemeName) => void
  source: SourceId
  driveDetail: string
  driveNote: string
  connecting: boolean
  onChooseBrowser: () => void
  onConnectDrive: () => void
  onSignOut: () => void
  family: Family
  onClose: () => void
}) {
  return (
    <div className="settings">
      <header className="toolbar">
        <strong className="settings-title">Settings</strong>
        <button type="button" className="settings-close" aria-label="Close" onClick={onClose}>
          <CloseIcon />
        </button>
      </header>
      <div className="settings-body">
        <p className="settings-label">Source</p>
        <div className="settings-card">
          <button
            type="button"
            className={source === "browser" ? "source-choice on" : "source-choice"}
            aria-pressed={source === "browser"}
            onClick={() => {
              if (source !== "browser") onChooseBrowser()
            }}
          >
            <span className="radio"><i /></span>
            <span>
              <span className="source-name">This browser</span>
              <span className="opt-sub">Stays on this device only.</span>
            </span>
          </button>
          <button
            type="button"
            className={source === "drive" ? "source-choice on" : "source-choice"}
            aria-pressed={source === "drive"}
            onClick={() => {
              if (source !== "drive") onConnectDrive()
            }}
          >
            <span className="radio"><i /></span>
            <span>
              <span className="source-name">Google Drive</span>
              <span className="opt-sub">
                {source === "drive" ? driveDetail : connecting ? "Signing in…" : "One file in your Drive."}
              </span>
            </span>
          </button>
          {source === "drive" && (
            <div className="source-options">
              <button type="button" className="settings-action" onClick={onSignOut}>Sign out</button>
            </div>
          )}
        </div>
        {driveNote && <p className="storage-note">{driveNote}</p>}

        <FamilySettings family={family} driveOn={source === "drive"} />

        <p className="settings-label">Theme</p>
        <div className="settings-choices">
          {(["dark", "light"] as const).map((name) => (
            <button
              key={name}
              type="button"
              className={theme === name ? "tag-pick on" : "tag-pick"}
              onClick={() => onTheme(name)}
            >
              {name[0].toUpperCase() + name.slice(1)}
            </button>
          ))}
        </div>

        <p className="settings-label">Legal</p>
        <p className="settings-legal">
          <a href="/privacy/" target="_blank" rel="noreferrer">Privacy Policy</a>
          <span aria-hidden="true"> · </span>
          <a href="/terms/" target="_blank" rel="noreferrer">Terms of Service</a>
        </p>
      </div>
    </div>
  )
}
