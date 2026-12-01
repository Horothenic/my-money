import { CloseIcon } from "./Icons"
import type { ThemeName } from "./theme"

export function Settings({
  theme,
  onTheme,
  onClose,
}: {
  theme: ThemeName
  onTheme: (theme: ThemeName) => void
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
          <div className="settings-row">
            <span>
              <span className="source-name">This browser</span>
              <span className="opt-sub">Local for now. Google Drive folders come later.</span>
            </span>
          </div>
        </div>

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
      </div>
    </div>
  )
}
