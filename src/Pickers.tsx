import { useEffect, useState, type PointerEvent as ReactPointerEvent } from "react"
import { usePopupExit } from "./popupExit"

export function ColorDialog({
  label,
  value,
  onSave,
  onClose,
}: {
  label: string
  value: string
  onSave: (hex: string) => void
  onClose: () => void
}) {
  const [hsv, setHsv] = useState(() => hexToHsv(value))
  const color = hsvToHex(hsv.h, hsv.s, hsv.v)
  const popup = usePopupExit(onClose)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      event.stopImmediatePropagation()
      popup.finish()
    }
    document.addEventListener("keydown", onKey, true)
    return () => document.removeEventListener("keydown", onKey, true)
  }, [popup.finish])

  function setHue(event: ReactPointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    const x = event.clientX - box.left - box.width / 2
    const y = event.clientY - box.top - box.height / 2
    if (Math.hypot(x, y) < box.width * 0.28) return
    const hue = (Math.atan2(y, x) * 180) / Math.PI + 90
    setHsv((current) => ({ ...current, h: (hue + 360) % 360 }))
  }

  function setSquare(event: ReactPointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    const s = clamp((event.clientX - box.left) / box.width)
    const v = clamp(1 - (event.clientY - box.top) / box.height)
    setHsv((current) => ({ ...current, s, v }))
  }

  return (
    <div className={popup.leaving ? "picker leaving" : "picker"} onMouseDown={popup.finish}>
      <div
        className={popup.leaving ? "picker-card leaving" : "picker-card"}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <h2>{label}</h2>
        <div className="color-tools">
          <div
            className="hue-wheel"
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId)
              setHue(event)
            }}
            onPointerMove={(event) => {
              if (event.currentTarget.hasPointerCapture(event.pointerId)) setHue(event)
            }}
          >
            <span className="hue-core" style={{ background: color }} />
            <span
              className="hue-dot"
              style={{
                left: `${50 + Math.sin((hsv.h * Math.PI) / 180) * 39}%`,
                top: `${50 - Math.cos((hsv.h * Math.PI) / 180) * 39}%`,
              }}
            />
          </div>
          <div
            className="sv-square"
            style={{ background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, ${hsvToHex(hsv.h, 1, 1)})` }}
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId)
              setSquare(event)
            }}
            onPointerMove={(event) => {
              if (event.currentTarget.hasPointerCapture(event.pointerId)) setSquare(event)
            }}
          >
            <span className="sv-dot" style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%` }} />
          </div>
        </div>
        <div className="picker-actions">
          <span />
          <div className="picker-actions-right">
            <button type="button" className="menu-btn" onClick={popup.finish}>Cancel</button>
            <button type="button" className="save-btn" onClick={() => { onSave(color); popup.finish() }}>Save</button>
          </div>
        </div>
      </div>
    </div>
  )
}

function clamp(value: number): number {
  return Math.min(1, Math.max(0, value))
}

function hexToHsv(hex: string): { h: number; s: number; v: number } {
  const value = Number.parseInt(hex.slice(1), 16)
  const r = ((value >> 16) & 255) / 255
  const g = ((value >> 8) & 255) / 255
  const b = (value & 255) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const delta = max - min
  let h = 0
  if (delta !== 0) {
    if (max === r) h = ((g - b) / delta) % 6
    else if (max === g) h = (b - r) / delta + 2
    else h = (r - g) / delta + 4
    h *= 60
    if (h < 0) h += 360
  }
  return { h, s: max === 0 ? 0 : delta / max, v: max }
}

function hsvToHex(h: number, s: number, v: number): string {
  const c = v * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = v - c
  let r = 0
  let g = 0
  let b = 0
  if (h < 60) [r, g, b] = [c, x, 0]
  else if (h < 120) [r, g, b] = [x, c, 0]
  else if (h < 180) [r, g, b] = [0, c, x]
  else if (h < 240) [r, g, b] = [0, x, c]
  else if (h < 300) [r, g, b] = [x, 0, c]
  else [r, g, b] = [c, 0, x]
  const channels = [r, g, b].map((channel) => Math.round((channel + m) * 255).toString(16).padStart(2, "0"))
  return `#${channels.join("")}`
}
