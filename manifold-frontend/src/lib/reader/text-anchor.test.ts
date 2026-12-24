import { describe, expect, it } from "vitest"

import {
  FLASH_HIGHLIGHT_NAME,
  NOTES_HIGHLIGHT_NAME,
  deleteCssHighlights,
  ensureHighlightStyleElement,
  hitTestHighlightRanges,
  setCssHighlights,
} from "@/lib/reader/css-highlights"
import {
  computeRangeCharOffsets,
  resolveCharRange,
} from "@/lib/reader/text-anchor"

function buildContainer() {
  const container = document.createElement("div")
  container.innerHTML =
    "<p>Hello <em>bright</em> world</p><p>Second <span>paragraph</span></p>"
  document.body.appendChild(container)
  return container
}

describe("text-anchor", () => {
  it("round-trips a range between text nodes", () => {
    const container = buildContainer()
    const textNodes: Text[] = []
    const walker = document.createTreeWalker(container, 4)
    let node = walker.nextNode()
    while (node) {
      textNodes.push(node as Text)
      node = walker.nextNode()
    }

    const range = document.createRange()
    range.setStart(textNodes[0], 2)
    range.setEnd(textNodes[2], 3)
    const original = range.toString()
    const offsets = computeRangeCharOffsets(container, range, document)
    const resolved = resolveCharRange(container, offsets.start, offsets.end, document)

    expect(original.length).toBeGreaterThan(0)
    expect(resolved?.toString()).toBe(original)
  })

  it("round-trips ranges whose boundaries are element offsets", () => {
    const container = buildContainer()
    const paragraphs = container.querySelectorAll("p")
    const range = document.createRange()
    range.setStart(container, 0)
    range.setEnd(paragraphs[0], 1)

    const original = range.toString()
    const offsets = computeRangeCharOffsets(container, range, document)
    const resolved = resolveCharRange(container, offsets.start, offsets.end, document)

    expect(original).toBe("Hello ")
    expect(resolved?.toString()).toBe(original)
  })

  it("returns null for invalid bounds", () => {
    const container = buildContainer()
    expect(resolveCharRange(container, -1, 2, document)).toBeNull()
    expect(resolveCharRange(container, 2, 2, document)).toBeNull()
    expect(resolveCharRange(container, 5, 2, document)).toBeNull()
    expect(resolveCharRange(container, 0, 10_000, document)).toBeNull()
    expect(resolveCharRange(document.createElement("div"), 0, 1, document)).toBeNull()
  })
})

describe("css-highlights", () => {
  it("is a safe no-op in jsdom and creates a single style element", () => {
    const win = window as unknown as Window & {
      CSS?: { highlights?: Map<string, unknown> }
      Highlight?: unknown
    }
    expect(typeof setCssHighlights(win, NOTES_HIGHLIGHT_NAME, [])).toBe("boolean")
    expect(() =>
      deleteCssHighlights(win, NOTES_HIGHLIGHT_NAME)
    ).not.toThrow()

    const doc = document.implementation.createHTMLDocument("test")
    ensureHighlightStyleElement(doc)
    ensureHighlightStyleElement(doc)
    expect(doc.querySelectorAll("style[data-reader-highlights]")).toHaveLength(1)
    expect(doc.querySelectorAll("style[data-reader-highlights]")
      .length).toBe(1)
  })

  it("registers and removes highlights with a mocked registry", () => {
    const win = window as unknown as Window & {
      CSS?: { highlights?: Map<string, unknown> }
      Highlight?: unknown
    }
    const previousCss = win.CSS
    const previousHighlight = win.Highlight
    const registry = new Map<string, unknown>()
    class FakeHighlight {
      ranges: AbstractRange[]
      constructor(...ranges: AbstractRange[]) {
        this.ranges = ranges
      }
    }
    win.CSS = { ...(win.CSS ?? {}), highlights: registry as never }
    win.Highlight = FakeHighlight as never

    try {
      const container = buildContainer()
      const range = document.createRange()
      range.selectNodeContents(container)
      const set = setCssHighlights(win, NOTES_HIGHLIGHT_NAME, [range])
      expect(set).toBe(true)
      expect(registry.has(NOTES_HIGHLIGHT_NAME)).toBe(true)

      expect(setCssHighlights(win, NOTES_HIGHLIGHT_NAME, [])).toBe(true)
      expect(registry.has(NOTES_HIGHLIGHT_NAME)).toBe(false)

      deleteCssHighlights(win, FLASH_HIGHLIGHT_NAME)
    } finally {
      win.CSS = previousCss
      win.Highlight = previousHighlight
      document.body.replaceChildren()
    }
  })

  it("hit-tests ranges without throwing when caretRangeFromPoint is absent", () => {
    const container = buildContainer()
    const range = document.createRange()
    range.selectNodeContents(container)
    const map = new Map<string, Range>([["note-1", range]])
    expect(hitTestHighlightRanges(document, map, 1, 1)).toBeNull()

    const doc = document as Document & {
      caretRangeFromPoint?: (x: number, y: number) => Range | null
    }
    const original = doc.caretRangeFromPoint
    doc.caretRangeFromPoint = () => {
      const caret = document.createRange()
      caret.setStart(container.firstChild as Node, 0)
      caret.setEnd(container.firstChild as Node, 0)
      return caret
    }
    try {
      expect(hitTestHighlightRanges(document, map, 1, 1)).toBe("note-1")
    } finally {
      doc.caretRangeFromPoint = original
    }
  })
})
