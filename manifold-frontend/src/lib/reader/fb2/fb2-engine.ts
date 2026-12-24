import { READER_MESSAGES } from "@/lib/reader/messages"
import { readerCssVariables } from "@/lib/reader/reader-theme"
import {
  ANNOTATION_TEXT_MAX_LENGTH,
  decodeNoteLocation,
} from "@/lib/reader/annotation-location"
import {
  FLASH_HIGHLIGHT_NAME,
  HIGHLIGHT_DURATION_MS,
  NOTES_HIGHLIGHT_NAME,
  deleteCssHighlights,
  ensureHighlightStyleElement,
  getRangeBoundingRectInMainWindow,
  hitTestHighlightRanges,
  setCssHighlights,
} from "@/lib/reader/css-highlights"
import { PROGRESS_MAX_LOCATION_LENGTH } from "@/lib/reader/config"
import { decodeLocation } from "@/lib/reader/location-codec"
import {
  computeRangeCharOffsets,
  resolveCharRange,
} from "@/lib/reader/text-anchor"
import type {
  EngineHighlightItem,
  NavigationOrigin,
  ReaderEngine,
  ReaderLocation,
  ReaderSettings,
  ReaderSnapshot,
  ReaderTarget,
  ReaderTextSelection,
  TocItem,
} from "@/lib/reader/types"
import { decodeFb2Bytes } from "@/lib/reader/fb2/fb2-decode"
import {
  buildFb2Toc,
  mapFb2Document,
} from "@/lib/reader/fb2/fb2-map"
import {
  extractFb2FromZip,
  isZipSignature,
} from "@/lib/reader/fb2/fb2-zip"

export type Fb2EngineOptions = {
  blob: Blob
  fallbackTitle?: string
  onEscape?: () => void
  onOpenNote?: (text: string) => void
  onContentPointerDown?: () => void
  onTextSelected?: (selection: ReaderTextSelection) => void
  onHighlightClick?: (noteId: string) => void
  onSelectionError?: (message: string) => void
  isNavigationBlocked?: () => boolean
}

const IFRAME_LOAD_TIMEOUT_MS = 15_000

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function waitForIframeLoad(
  iframe: HTMLIFrameElement,
  signal?: { disposed: () => boolean }
): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false
    let timer: ReturnType<typeof setTimeout> | null = null

    const finish = (error?: Error) => {
      if (settled) {
        return
      }
      settled = true
      if (timer !== null) {
        clearTimeout(timer)
      }
      iframe.removeEventListener("load", onLoad)
      iframe.removeEventListener("error", onError)
      if (error) {
        reject(error)
      } else {
        resolve()
      }
    }

    const onLoad = () => finish()
    const onError = () => finish(new Error(READER_MESSAGES.fb2Corrupt))

    iframe.addEventListener("load", onLoad)
    iframe.addEventListener("error", onError)

    timer = setTimeout(() => {
      if (signal?.disposed()) {
        finish(new Error(READER_MESSAGES.fb2Corrupt))
        return
      }
      finish(new Error(READER_MESSAGES.fb2Corrupt))
    }, IFRAME_LOAD_TIMEOUT_MS)
  })
}

export class Fb2Engine implements ReaderEngine {
  private readonly blob: Blob
  private readonly fallbackTitle?: string
  private readonly onEscape?: () => void
  private readonly onOpenNote?: (text: string) => void
  private readonly onContentPointerDown?: () => void
  private readonly onTextSelected?: (selection: ReaderTextSelection) => void
  private readonly onHighlightClick?: (noteId: string) => void
  private readonly onSelectionError?: (message: string) => void
  private readonly isNavigationBlocked?: () => boolean
  private container: HTMLElement | null = null
  private iframe: HTMLIFrameElement | null = null
  private disposed = false
  private chapterElements: HTMLElement[] = []
  private chapterLengths: number[] = []
  private blobUrls: string[] = []
  private noteTexts = new Map<string, string>()
  private highlights: readonly EngineHighlightItem[] = []
  private fb2Ranges = new Map<string, Range>()
  private selectionTimer: ReturnType<typeof setTimeout> | null = null
  private flashTimer: ReturnType<typeof setTimeout> | null = null
  private currentSectionIndex = 0
  private currentRatio = 0
  private currentPercent = 0
  private snapshot: ReaderSnapshot = {
    revision: 0,
    phase: "mounting",
    location: null,
    percent: null,
    toc: [],
    lastNavigation: "restore",
    error: null,
  }
  private listeners = new Set<() => void>()
  private cleanups: Array<() => void> = []
  private scrollRaf: number | null = null
  private programmaticUntil = 0
  private programmaticOrigin: NavigationOrigin = "layout"
  private userIntentUntil = 0
  private resizeObserver: ResizeObserver | null = null
  private resizeTimer: ReturnType<typeof setTimeout> | null = null

  constructor(options: Fb2EngineOptions) {
    this.blob = options.blob
    this.fallbackTitle = options.fallbackTitle
    this.onEscape = options.onEscape
    this.onOpenNote = options.onOpenNote
    this.onContentPointerDown = options.onContentPointerDown
    this.onTextSelected = options.onTextSelected
    this.onHighlightClick = options.onHighlightClick
    this.onSelectionError = options.onSelectionError
    this.isNavigationBlocked = options.isNavigationBlocked
  }

  getSnapshot = (): ReaderSnapshot => this.snapshot

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private updateSnapshot(patch: Partial<ReaderSnapshot>) {
    this.snapshot = {
      ...this.snapshot,
      ...patch,
      revision: this.snapshot.revision + 1,
    }

    for (const listener of [...this.listeners]) {
      listener()
    }
  }

  private getDocument() {
    return this.iframe?.contentDocument ?? null
  }

  private getWindow() {
    return this.iframe?.contentWindow ?? null
  }

  private computePercent(sectionIndex: number, ratio: number) {
    const lengths = this.chapterLengths
    const total = lengths.reduce((sum, length) => sum + Math.max(1, length), 0)

    if (total <= 0) {
      return 0
    }

    let readBefore = 0
    for (let i = 0; i < sectionIndex && i < lengths.length; i += 1) {
      readBefore += Math.max(1, lengths[i])
    }

    const currentLength = Math.max(1, lengths[sectionIndex] ?? 1)
    const value = (100 * (readBefore + ratio * currentLength)) / total
    return Math.round(clamp(value, 0, 100) * 100) / 100
  }

  private readScrollState() {
    const win = this.getWindow()
    const doc = this.getDocument()

    if (!win || !doc || this.chapterElements.length === 0) {
      return {
        sectionIndex: this.currentSectionIndex,
        scrollRatio: this.currentRatio,
        percent: this.currentPercent,
      }
    }

    const scrollY =
      win.scrollY || win.pageYOffset || doc.documentElement.scrollTop || 0

    let sectionIndex = 0

    for (let i = 0; i < this.chapterElements.length; i += 1) {
      const top =
        this.chapterElements[i].getBoundingClientRect().top + scrollY
      if (top <= scrollY + 4) {
        sectionIndex = i
      }
    }

    sectionIndex = clamp(sectionIndex, 0, this.chapterElements.length - 1)
    const element = this.chapterElements[sectionIndex]
    const rect = element.getBoundingClientRect()
    const chapterTop = rect.top + scrollY
    const chapterHeight = Math.max(1, rect.height)
    const scrollRatio = clamp((scrollY - chapterTop) / chapterHeight, 0, 1)

    return {
      sectionIndex,
      scrollRatio,
      percent: this.computePercent(sectionIndex, scrollRatio),
    }
  }

  private applyScrollState(origin: NavigationOrigin, force = false) {
    const state = this.readScrollState()
    const sameLocation =
      state.sectionIndex === this.currentSectionIndex &&
      Math.abs(state.scrollRatio - this.currentRatio) < 0.002 &&
      Math.abs(state.percent - this.currentPercent) < 0.01

    this.currentSectionIndex = state.sectionIndex
    this.currentRatio = state.scrollRatio
    this.currentPercent = state.percent

    if (sameLocation && !force) {
      return
    }

    this.updateSnapshot({
      phase: "ready",
      location: {
        type: "fb2",
        sectionIndex: state.sectionIndex,
        scrollRatio: state.scrollRatio,
      },
      percent: state.percent,
      lastNavigation: origin,
      error: null,
    })
  }

  private scrollToPosition(
    sectionIndex: number,
    scrollRatio: number,
    origin: NavigationOrigin
  ) {
    const win = this.getWindow()
    const doc = this.getDocument()

    if (!win || !doc || this.chapterElements.length === 0) {
      return
    }

    const index = clamp(
      Math.trunc(sectionIndex),
      0,
      this.chapterElements.length - 1
    )
    const ratio = clamp(scrollRatio, 0, 1)
    const element = this.chapterElements[index]
    const scrollY =
      win.scrollY || win.pageYOffset || doc.documentElement.scrollTop || 0
    const rect = element.getBoundingClientRect()
    const chapterTop = rect.top + scrollY
    const chapterHeight = Math.max(1, rect.height)
    const viewportHeight =
      this.iframe?.clientHeight || win.innerHeight || doc.documentElement.clientHeight
    const maxScrollY = Math.max(
      0,
      doc.documentElement.scrollHeight - viewportHeight
    )
    const top = Math.min(
      maxScrollY,
      Math.max(0, chapterTop + ratio * chapterHeight)
    )

    this.programmaticUntil = Date.now() + 300
    this.programmaticOrigin = origin
    win.scrollTo({ top, behavior: "auto" })
  }

  private scrollToAnchor(anchorId: string) {
    const win = this.getWindow()
    const doc = this.getDocument()

    if (!win || !doc) {
      return
    }

    const target = Array.from(doc.querySelectorAll("[id]")).find(
      (element) => element.getAttribute("id") === anchorId
    )

    if (!target) {
      return
    }

    const scrollY =
      win.scrollY || win.pageYOffset || doc.documentElement.scrollTop || 0
    const top = Math.max(0, target.getBoundingClientRect().top + scrollY - 16)
    this.programmaticUntil = Date.now() + 300
    this.programmaticOrigin = "user"
    this.userIntentUntil = Date.now() + 500
    win.scrollTo({ top, behavior: "auto" })
    this.applyScrollState("user")
  }

  private openNote(noteId: string) {
    const text = this.noteTexts.get(noteId) ?? READER_MESSAGES.noteNotFound
    this.onOpenNote?.(text)
  }

  private attachDocumentListeners() {
    const doc = this.getDocument()
    const win = this.getWindow()

    if (!doc || !win) {
      return
    }

    const onScroll = () => {
      if (this.scrollRaf !== null) {
        return
      }

      const raf =
        typeof win.requestAnimationFrame === "function"
          ? win.requestAnimationFrame.bind(win)
          : (callback: FrameRequestCallback) =>
              window.setTimeout(() => callback(Date.now()), 16)

      this.scrollRaf = raf(() => {
        this.scrollRaf = null
        const now = Date.now()
        const origin: NavigationOrigin =
          now <= this.programmaticUntil
            ? this.programmaticOrigin
            : now <= this.userIntentUntil
              ? "user"
              : "layout"
        this.applyScrollState(origin)
      })
    }

    const markIntent = () => {
      this.userIntentUntil = Date.now() + 500
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) {
        return
      }

      if (event.key === "Escape") {
        this.onEscape?.()
        return
      }

      const target = event.target as Element | null
      const interactive = target?.closest?.(
        "[data-note-id], [data-anchor-id]"
      )

      if (interactive && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault()
        this.activateInteractive(interactive)
        return
      }

      if (
        this.isNavigationBlocked?.() &&
        (event.key === "ArrowLeft" ||
          event.key === "ArrowRight" ||
          event.key === "PageUp" ||
          event.key === "PageDown")
      ) {
        return
      }

      if (event.key === "ArrowLeft") {
        event.preventDefault()
        void this.prev()
      } else if (event.key === "ArrowRight") {
        event.preventDefault()
        void this.next()
      } else if (event.key === "PageUp") {
        event.preventDefault()
        void this.prev()
      } else if (event.key === "PageDown") {
        event.preventDefault()
        void this.next()
      } else if (
        event.key === "ArrowUp" ||
        event.key === "ArrowDown" ||
        event.key === " "
      ) {
        markIntent()
      }
    }

    const onClick = (event: MouseEvent) => {
      const target = event.target as Element | null
      const interactive = target?.closest?.(
        "[data-note-id], [data-anchor-id]"
      )

      if (interactive) {
        event.preventDefault()
        this.activateInteractive(interactive)
        return
      }

      const selection = win.getSelection()
      if (selection && !selection.isCollapsed) {
        return
      }

      if (this.fb2Ranges.size === 0) {
        return
      }

      const noteId = hitTestHighlightRanges(
        doc,
        this.fb2Ranges,
        event.clientX,
        event.clientY
      )
      if (noteId) {
        event.preventDefault()
        this.onHighlightClick?.(noteId)
      }
    }

    const onSelectionChange = () => {
      if (this.selectionTimer !== null) {
        clearTimeout(this.selectionTimer)
      }
      this.selectionTimer = setTimeout(() => {
        this.selectionTimer = null
        this.captureSelection()
      }, 80)
    }

    const onPointerDown = () => {
      this.onContentPointerDown?.()
    }

    doc.addEventListener("scroll", onScroll, { passive: true })
    win.addEventListener("scroll", onScroll, { passive: true })
    doc.addEventListener("wheel", markIntent, { passive: true })
    doc.addEventListener("touchmove", markIntent, { passive: true })
    doc.addEventListener("keydown", onKeyDown)
    doc.addEventListener("click", onClick)
    doc.addEventListener("pointerdown", onPointerDown)
    doc.addEventListener("selectionchange", onSelectionChange)

    this.cleanups.push(() => {
      doc.removeEventListener("scroll", onScroll)
      win.removeEventListener("scroll", onScroll)
      doc.removeEventListener("wheel", markIntent)
      doc.removeEventListener("touchmove", markIntent)
      doc.removeEventListener("keydown", onKeyDown)
      doc.removeEventListener("click", onClick)
      doc.removeEventListener("pointerdown", onPointerDown)
      doc.removeEventListener("selectionchange", onSelectionChange)
      if (this.selectionTimer !== null) {
        clearTimeout(this.selectionTimer)
        this.selectionTimer = null
      }
    })
  }

  private captureSelection(): void {
    if (this.disposed) {
      return
    }

    const win = this.getWindow()
    const doc = this.getDocument()
    if (!win || !doc) {
      return
    }

    const selection = win.getSelection()
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
      return
    }

    const range = selection.getRangeAt(0)
    if (range.collapsed) {
      return
    }

    const startNode =
      range.startContainer.nodeType === 1
        ? range.startContainer
        : range.startContainer.parentNode
    const endNode =
      range.endContainer.nodeType === 1
        ? range.endContainer
        : range.endContainer.parentNode
    const startSection = (startNode as Element | null)?.closest?.(
      "section[data-section-index]"
    )
    const endSection = (endNode as Element | null)?.closest?.(
      "section[data-section-index]"
    )

    if (!startSection || startSection !== endSection) {
      return
    }

    const sectionIndex = Number(
      startSection.getAttribute("data-section-index")
    )
    if (!Number.isInteger(sectionIndex) || sectionIndex < 0) {
      return
    }

    const indexInChapters = this.chapterElements.indexOf(
      startSection as HTMLElement
    )
    const resolvedSectionIndex =
      indexInChapters >= 0 ? indexInChapters : sectionIndex

    let start: number
    let end: number
    try {
      ;({ start, end } = computeRangeCharOffsets(
        startSection as HTMLElement,
        range,
        doc
      ))
    } catch {
      return
    }
    if (end <= start) {
      return
    }

    const quote = range.toString()
    if (!quote.trim()) {
      selection.removeAllRanges()
      return
    }
    if (quote.length > ANNOTATION_TEXT_MAX_LENGTH) {
      selection.removeAllRanges()
      this.onSelectionError?.(READER_MESSAGES.selectionTooLong)
      return
    }

    const scrollRatio = Math.min(1, Math.max(0, this.currentRatio))
    const locationJson = JSON.stringify({
      type: "fb2",
      sectionIndex: resolvedSectionIndex,
      scrollRatio,
      start,
      end,
    })
    if (locationJson.length > PROGRESS_MAX_LOCATION_LENGTH) {
      selection.removeAllRanges()
      this.onSelectionError?.(READER_MESSAGES.locationTooLong)
      return
    }

    const rect = getRangeBoundingRectInMainWindow(range, this.iframe)
    this.onTextSelected?.({
      locationType: "fb2",
      locationJson,
      quote,
      rect,
    })
  }

  clearSelection(): void {
    try {
      this.getWindow()?.getSelection()?.removeAllRanges()
    } catch {
      // The iframe may already be detached during teardown.
    }
  }

  setHighlights(items: readonly EngineHighlightItem[]): void {
    this.highlights = [...items]
    this.applyFb2Highlights()
  }

  private applyFb2Highlights(): void {
    const doc = this.getDocument()
    const win = this.getWindow()
    if (!doc || !win) {
      return
    }

    ensureHighlightStyleElement(doc)

    const sectionMap = new Map<number, HTMLElement>()
    for (const element of Array.from(
      doc.querySelectorAll("section[data-section-index]")
    )) {
      const index = Number(element.getAttribute("data-section-index"))
      if (Number.isInteger(index)) {
        sectionMap.set(index, element as HTMLElement)
      }
    }

    const rangesById = new Map<string, Range>()
    for (const item of this.highlights) {
      if (item.quote === null) {
        continue
      }
      const location = decodeNoteLocation(item.locationJson, "fb2")
      if (location?.type !== "fb2") {
        continue
      }
      const section = sectionMap.get(location.sectionIndex)
      if (!section) {
        continue
      }
      const range = resolveCharRange(section, location.start, location.end, doc)
      if (range) {
        rangesById.set(item.id, range)
      }
    }

    this.fb2Ranges = rangesById
    setCssHighlights(win, NOTES_HIGHLIGHT_NAME, [...rangesById.values()])
  }

  async reveal(locationJson: string, flash: boolean): Promise<void> {
    const base = decodeLocation(locationJson, "fb2")
    if (
      !base ||
      base.type !== "fb2" ||
      this.disposed ||
      this.chapterElements.length === 0
    ) {
      return
    }

    const doc = this.getDocument()
    const win = this.getWindow()
    if (!doc || !win) {
      return
    }

    const anchor = decodeNoteLocation(locationJson, "fb2")
    const anchorFb2 = anchor?.type === "fb2" ? anchor : null
    let targetSectionEl: HTMLElement | undefined
    if (anchorFb2) {
      targetSectionEl = this.chapterElements.find(
        (element) =>
          Number(element.getAttribute("data-section-index")) ===
          anchorFb2.sectionIndex
      )
      if (!targetSectionEl) {
        targetSectionEl =
          this.chapterElements[
            clamp(
              base.sectionIndex,
              0,
              this.chapterElements.length - 1
            )
          ]
      }
    }

    const range =
      anchorFb2 && targetSectionEl
        ? resolveCharRange(
            targetSectionEl,
            anchorFb2.start,
            anchorFb2.end,
            doc
          )
        : null

    if (range) {
      const rect = range.getBoundingClientRect()
      const scrollY =
        win.scrollY || win.pageYOffset || doc.documentElement.scrollTop || 0
      const viewportHeight =
        this.iframe?.clientHeight ||
        win.innerHeight ||
        doc.documentElement.clientHeight ||
        600
      const maxScrollY = Math.max(
        0,
        doc.documentElement.scrollHeight - viewportHeight
      )
      const top = Math.min(
        maxScrollY,
        Math.max(0, scrollY + rect.top - viewportHeight * 0.25)
      )
      this.programmaticUntil = Date.now() + 300
      this.programmaticOrigin = "user"
      this.userIntentUntil = Date.now() + 500
      win.scrollTo({ top, behavior: "auto" })
      this.applyScrollState("user", true)
    } else {
      this.userIntentUntil = Date.now() + 500
      this.scrollToPosition(base.sectionIndex, base.scrollRatio, "user")
      this.applyScrollState("user", true)
    }

    if (this.flashTimer !== null) {
      clearTimeout(this.flashTimer)
      this.flashTimer = null
    }
    deleteCssHighlights(win, FLASH_HIGHLIGHT_NAME)
    if (flash && range) {
      setCssHighlights(win, FLASH_HIGHLIGHT_NAME, [range])
      const flashTimer = setTimeout(() => {
        deleteCssHighlights(win, FLASH_HIGHLIGHT_NAME)
        if (this.flashTimer === flashTimer) {
          this.flashTimer = null
        }
      }, HIGHLIGHT_DURATION_MS)
      this.flashTimer = flashTimer
    }
  }

  private activateInteractive(element: Element) {
    const noteId = element.getAttribute("data-note-id")

    if (noteId) {
      this.openNote(noteId)
      return
    }

    const anchorId = element.getAttribute("data-anchor-id")
    if (anchorId) {
      this.scrollToAnchor(anchorId)
    }
  }

  private async waitForFonts() {
    const doc = this.getDocument()
    const fonts = doc?.fonts

    if (!fonts?.ready) {
      return
    }

    await Promise.race([
      fonts.ready.catch(() => undefined),
      new Promise<void>((resolve) => setTimeout(resolve, 1000)),
    ])
  }

  private observeResize() {
    if (!this.iframe || typeof ResizeObserver === "undefined") {
      return
    }

    this.resizeObserver = new ResizeObserver(() => {
      if (this.resizeTimer !== null) {
        clearTimeout(this.resizeTimer)
      }

      this.resizeTimer = setTimeout(() => {
        this.resizeTimer = null
        if (this.disposed) {
          return
        }
        const sectionIndex = this.currentSectionIndex
        const ratio = this.currentRatio
        this.scrollToPosition(sectionIndex, ratio, "layout")
        this.applyScrollState("layout", true)
      }, 150)
    })

    this.resizeObserver.observe(this.iframe)
  }

  async mount(
    container: HTMLElement,
    initialLocation: ReaderLocation | null,
    settings: ReaderSettings
  ): Promise<void> {
    this.container = container
    this.disposed = false

    const iframe = document.createElement("iframe")
    iframe.setAttribute("sandbox", "allow-same-origin")
    iframe.style.width = "100%"
    iframe.style.height = "100%"
    iframe.style.border = "0"
    iframe.style.display = "block"
    iframe.style.flex = "1"
    iframe.style.minHeight = "0"
    container.replaceChildren(iframe)
    this.iframe = iframe

    try {
      const allBytes = new Uint8Array(await this.blob.arrayBuffer())

      if (this.disposed) {
        return
      }

      const fb2Bytes = isZipSignature(allBytes)
        ? await extractFb2FromZip(allBytes)
        : allBytes

      if (this.disposed) {
        return
      }

      const xmlDoc = decodeFb2Bytes(fb2Bytes)

      if (this.disposed) {
        return
      }

      const mapped = mapFb2Document(xmlDoc, {
        settings,
        fallbackTitle: this.fallbackTitle,
      })
      this.blobUrls = mapped.blobUrls
      this.noteTexts = mapped.noteTexts
      this.chapterLengths = mapped.chapters.map((chapter) => chapter.plainLength)
      const toc: TocItem[] = buildFb2Toc(mapped.chapters)

      const loadPromise = waitForIframeLoad(iframe, {
        disposed: () => this.disposed,
      })
      iframe.srcdoc = mapped.html
      await loadPromise

      if (this.disposed) {
        return
      }

      const doc = this.getDocument()
      const win = this.getWindow()

      if (!doc || !win) {
        throw new Error(READER_MESSAGES.fb2Corrupt)
      }

      const sections = Array.from(
        doc.querySelectorAll("section[data-section-index]")
      )
      this.chapterElements = sections
        .map((element) => {
          const index = Number(element.getAttribute("data-section-index"))
          return { element: element as HTMLElement, index }
        })
        .sort((a, b) => a.index - b.index)
        .map((item) => item.element)

      const targetIndex =
        initialLocation?.type === "fb2"
          ? clamp(
              Math.trunc(initialLocation.sectionIndex),
              0,
              Math.max(0, this.chapterElements.length - 1)
            )
          : 0
      const targetRatio =
        initialLocation?.type === "fb2"
          ? clamp(initialLocation.scrollRatio, 0, 1)
          : 0

      if (this.chapterElements.length > 0) {
        this.scrollToPosition(targetIndex, targetRatio, "restore")
      }

      const state = this.readScrollState()
      this.currentSectionIndex = state.sectionIndex
      this.currentRatio = state.scrollRatio
      this.currentPercent = state.percent

      this.attachDocumentListeners()
      this.observeResize()
      this.applyFb2Highlights()

      this.updateSnapshot({
        phase: "ready",
        toc,
        location:
          this.chapterElements.length > 0
            ? {
                type: "fb2",
                sectionIndex: state.sectionIndex,
                scrollRatio: state.scrollRatio,
              }
            : null,
        percent: state.percent,
        lastNavigation: "restore",
        error: null,
      })
    } catch (error) {
      if (this.disposed) {
        return
      }

      const message =
        error instanceof Error && error.message
          ? error.message
          : READER_MESSAGES.fb2Corrupt

      this.updateSnapshot({
        phase: "error",
        error: message,
        lastNavigation: "layout",
      })
    }
  }

  private getViewportHeight() {
    const win = this.getWindow()
    const doc = this.getDocument()
    return (
      this.iframe?.clientHeight ||
      win?.innerHeight ||
      doc?.documentElement.clientHeight ||
      600
    )
  }

  private async scrollByUserDelta(delta: number) {
    const win = this.getWindow()
    const doc = this.getDocument()

    if (this.disposed || !win || !doc) {
      return
    }

    const current =
      win.scrollY || win.pageYOffset || doc.documentElement.scrollTop || 0
    const maxScroll = Math.max(
      0,
      doc.documentElement.scrollHeight - this.getViewportHeight()
    )
    const target = clamp(current + delta, 0, maxScroll)

    if (Math.abs(target - current) < 1) {
      return
    }

    this.programmaticUntil = Date.now() + 300
    this.programmaticOrigin = "user"
    this.userIntentUntil = Date.now() + 500
    win.scrollTo({ top: target, behavior: "auto" })
    this.applyScrollState("user", true)
  }

  async next(): Promise<void> {
    const step = Math.max(40, Math.round(this.getViewportHeight() * 0.85))
    await this.scrollByUserDelta(step)
  }

  async prev(): Promise<void> {
    const step = Math.max(40, Math.round(this.getViewportHeight() * 0.85))
    await this.scrollByUserDelta(-step)
  }

  async goTo(target: ReaderTarget): Promise<void> {
    if (target.type !== "fb2") {
      throw new Error("Unsupported FB2 target.")
    }

    if (this.disposed || this.chapterElements.length === 0) {
      return
    }

    this.userIntentUntil = Date.now() + 500
    this.scrollToPosition(target.sectionIndex, target.scrollRatio, "user")
    this.applyScrollState("user", true)
  }

  async applySettings(nextSettings: ReaderSettings): Promise<void> {
    if (this.disposed) {
      return
    }

    const savedIndex = this.currentSectionIndex
    const savedRatio = this.currentRatio
    const doc = this.getDocument()

    if (doc) {
      const varsStyle = doc.getElementById("reader-vars")
      if (varsStyle) {
        varsStyle.textContent = `:root { ${readerCssVariables(nextSettings)} }`
      }
    }

    this.updateSnapshot({
      phase: "restoring",
      lastNavigation: "layout",
    })

    await this.waitForFonts()

    if (this.disposed) {
      return
    }

    this.scrollToPosition(savedIndex, savedRatio, "layout")
    const state = this.readScrollState()
    this.currentSectionIndex = state.sectionIndex
    this.currentRatio = state.scrollRatio
    this.currentPercent = state.percent
    this.applyFb2Highlights()

    this.updateSnapshot({
      phase: "ready",
      location: {
        type: "fb2",
        sectionIndex: state.sectionIndex,
        scrollRatio: state.scrollRatio,
      },
      percent: state.percent,
      lastNavigation: "layout",
    })
  }

  async destroy(): Promise<void> {
    if (this.disposed) {
      return
    }

    this.disposed = true

    if (this.selectionTimer !== null) {
      clearTimeout(this.selectionTimer)
      this.selectionTimer = null
    }
    if (this.flashTimer !== null) {
      clearTimeout(this.flashTimer)
      this.flashTimer = null
    }
    const win = this.getWindow()
    if (win) {
      deleteCssHighlights(win, NOTES_HIGHLIGHT_NAME)
      deleteCssHighlights(win, FLASH_HIGHLIGHT_NAME)
    }
    this.fb2Ranges.clear()

    for (const cleanup of this.cleanups.splice(0)) {
      cleanup()
    }

    if (this.scrollRaf !== null) {
      const win = this.getWindow()
      if (win && typeof win.cancelAnimationFrame === "function") {
        win.cancelAnimationFrame(this.scrollRaf)
      }
      this.scrollRaf = null
    }

    if (this.resizeTimer !== null) {
      clearTimeout(this.resizeTimer)
      this.resizeTimer = null
    }

    this.resizeObserver?.disconnect()
    this.resizeObserver = null

    for (const url of this.blobUrls) {
      try {
        if (typeof URL.revokeObjectURL === "function") {
          URL.revokeObjectURL(url)
        }
      } catch {
        // Ignore revoke failures.
      }
    }
    this.blobUrls = []

    this.iframe?.remove()
    this.iframe = null
    this.container?.replaceChildren()
    this.container = null
    this.chapterElements = []
    this.listeners.clear()
  }
}
