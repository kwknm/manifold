export const NOTES_HIGHLIGHT_NAME = "manifold-notes"
export const FLASH_HIGHLIGHT_NAME = "manifold-note-flash"
export const HIGHLIGHT_DURATION_MS = 2500

export const HIGHLIGHT_STYLE_RULES =
  "::highlight(manifold-notes) { background-color: rgba(245, 158, 11, 0.35); } ::highlight(manifold-note-flash) { background-color: rgba(245, 158, 11, 0.65); }"

type HighlightWindow = Window & {
  CSS?: { highlights?: HighlightRegistry }
  Highlight?: new (...ranges: AbstractRange[]) => Highlight
}

function getHighlightRegistry(win: Window): HighlightRegistry | undefined {
  return (win as HighlightWindow).CSS?.highlights
}

function getHighlightCtor(
  win: Window
): (new (...ranges: AbstractRange[]) => Highlight) | undefined {
  return (win as HighlightWindow).Highlight
}

export function ensureHighlightStyleElement(doc: Document): void {
  const existing = doc.querySelector("style[data-reader-highlights]")
  if (existing) {
    return
  }

  const style = doc.createElement("style")
  style.setAttribute("data-reader-highlights", "")
  style.textContent = HIGHLIGHT_STYLE_RULES
  const parent = doc.head ?? doc.documentElement
  if (parent) {
    parent.appendChild(style)
  }
}

export function setCssHighlights(
  win: Window,
  name: string,
  ranges: readonly Range[]
): boolean {
  const registry = getHighlightRegistry(win)
  if (!registry) {
    return false
  }

  if (ranges.length === 0) {
    try {
      registry.delete(name)
    } catch {
      return false
    }
    return true
  }

  const ctor = getHighlightCtor(win)
  if (!ctor) {
    return false
  }

  try {
    registry.set(name, new ctor(...ranges))
    return true
  } catch {
    return false
  }
}

export function deleteCssHighlights(win: Window, name: string): void {
  try {
    getHighlightRegistry(win)?.delete(name)
  } catch {
    // Highlight registry is optional (e.g. jsdom).
  }
}

export function hitTestHighlightRanges(
  doc: Document,
  rangesById: ReadonlyMap<string, Range>,
  clientX: number,
  clientY: number
): string | null {
  const d = doc as Document & {
    caretRangeFromPoint?: (x: number, y: number) => Range | null
  }
  if (typeof d.caretRangeFromPoint !== "function") {
    return null
  }

  let caret: Range | null
  try {
    caret = d.caretRangeFromPoint(clientX, clientY)
  } catch {
    return null
  }

  if (!caret) {
    return null
  }

  for (const [id, range] of rangesById) {
    try {
      if (
        range.isPointInRange(caret.startContainer, caret.startOffset)
      ) {
        return id
      }
    } catch {
      continue
    }
  }

  return null
}

export function getRangeBoundingRectInMainWindow(
  range: Range,
  frameElement?: Element | null
): {
  top: number
  left: number
  right: number
  bottom: number
  width: number
  height: number
} {
  const rect = range.getBoundingClientRect()
  const frameRect = frameElement ? frameElement.getBoundingClientRect() : null
  const offsetLeft = frameRect?.left ?? 0
  const offsetTop = frameRect?.top ?? 0
  return {
    top: rect.top + offsetTop,
    left: rect.left + offsetLeft,
    right: rect.right + offsetLeft,
    bottom: rect.bottom + offsetTop,
    width: rect.width,
    height: rect.height,
  }
}
