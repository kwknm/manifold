import { unzipSync } from "fflate"
import ePub, {
  EpubCFI,
  type Book,
  type Contents,
  type NavItem,
  type Rendition,
} from "epubjs"

import { isEditableTarget } from "@/lib/keyboard"
import {
  ANNOTATION_TEXT_MAX_LENGTH,
  decodeNoteLocation,
  serializeNoteLocation,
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
import { cleanSectionMarkup } from "@/lib/reader/epub-section-policy"
import { decodeLocation } from "@/lib/reader/location-codec"
import { READER_MESSAGES } from "@/lib/reader/messages"
import { buildReaderBaseCss } from "@/lib/reader/reader-theme"
import {
  EPUB_DISPLAY_TIMEOUT_MS,
  EPUB_OPEN_TIMEOUT_MS,
} from "@/lib/reader/config"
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

type EpubLocationEvent = {
  start?: { cfi?: string; href?: string }
}

type LocationsLike = {
  pause?: number
  generate?: (chars?: number) => Promise<unknown>
  length: () => number
  percentageFromCfi: (cfi: string) => unknown
}

type ThemeLike = {
  registerCss?: (name: string, css: string) => void
  register?: (name: string, rules: unknown) => void
  select?: (name: string) => void
  update?: (name: string) => void
}

type RelocatedWaiter = {
  promise: Promise<boolean>
  resolve: (moved: boolean) => void
  timer: ReturnType<typeof setTimeout>
}

export type EpubEngineOptions = {
  blob: Blob
  onEscape?: () => void
  onContentPointerDown?: () => void
  onTextSelected?: (selection: ReaderTextSelection) => void
  onHighlightClick?: (noteId: string) => void
  onSelectionError?: (message: string) => void
  isNavigationBlocked?: () => boolean
}

function mapToc(items: NavItem[] | undefined): TocItem[] {
  if (!Array.isArray(items)) {
    return []
  }

  return items.map((item) => ({
    label: String(item.label ?? "").trim(),
    target: { type: "epub" as const, href: String(item.href ?? "") },
    children: mapToc(item.subitems),
  }))
}

export class EpubEngine implements ReaderEngine {
  private readonly blob: Blob
  private readonly onEscape?: () => void
  private readonly onContentPointerDown?: () => void
  private readonly onTextSelected?: (selection: ReaderTextSelection) => void
  private readonly onHighlightClick?: (noteId: string) => void
  private readonly onSelectionError?: (message: string) => void
  private readonly isNavigationBlocked?: () => boolean
  private container: HTMLElement | null = null
  private stage: HTMLDivElement | null = null
  private activeThemeName = "reader"
  private book: Book | null = null
  private rendition: Rendition | null = null
  private settings: ReaderSettings | null = null
  private disposed = false
  private locationsStarted = false
  private currentCfi: string | null = null
  private expectedOrigin: NavigationOrigin = "restore"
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
  private contentCleanups = new Map<Document, () => void>()
  private relocatedWaiters: RelocatedWaiter[] = []
  private parsedHighlights: Array<{ id: string; cfi: string; spinePos: number }> =
    []
  private rangesByDoc = new Map<Document, Map<string, Range>>()
  private flashTimer: ReturnType<typeof setTimeout> | null = null

  constructor(options: EpubEngineOptions) {
    this.blob = options.blob
    this.onEscape = options.onEscape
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

  private fail(message: string) {
    if (this.disposed) {
      return
    }

    this.updateSnapshot({
      phase: "error",
      error: message,
      lastNavigation: "layout",
    })
  }

  private createRelocatedWaiter(timeoutMs: number): RelocatedWaiter {
    let resolveFn: (moved: boolean) => void = () => undefined
    const promise = new Promise<boolean>((resolve) => {
      resolveFn = resolve
    })

    const waiter: RelocatedWaiter = {
      promise,
      resolve: (moved) => {
        clearTimeout(waiter.timer)
        resolveFn(moved)
      },
      timer: setTimeout(() => resolveFn(false), timeoutMs),
    }

    this.relocatedWaiters.push(waiter)
    return waiter
  }

  private resolveRelocatedWaiters(moved: boolean) {
    const waiters = this.relocatedWaiters.splice(0)
    for (const waiter of waiters) {
      waiter.resolve(moved)
    }
  }

  private waitForBookOpen(book: Book): Promise<void> {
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
        book.off("openFailed", onFailed)
        if (error) {
          reject(error)
        } else {
          resolve()
        }
      }

      const onFailed = () => {
        finish(new Error(READER_MESSAGES.epubCorrupt))
      }

      book.on("openFailed", onFailed)
      timer = setTimeout(() => {
        finish(new Error(READER_MESSAGES.epubCorrupt))
      }, EPUB_OPEN_TIMEOUT_MS)

      book.opened.then(
        () => finish(),
        () => finish(new Error(READER_MESSAGES.epubCorrupt))
      )
    })
  }

  private registerSectionPolicy(book: Book) {
    const spine = book.spine as unknown as {
      hooks?: {
        serialize?: {
          register?: (
            callback: (output: string, section: unknown) => void
          ) => void
        }
      }
    }

    spine.hooks?.serialize?.register?.((output, section) => {
      const target = section as { output?: string }

      try {
        target.output = cleanSectionMarkup(target.output ?? output)
      } catch {
        target.output = "<!DOCTYPE html><html><head></head><body></body></html>"
      }
    })
  }

  private applyRenditionTheme(rendition: Rendition, settings: ReaderSettings) {
    const themes = rendition.themes as unknown as ThemeLike
    const name = "reader"
    const css = buildReaderBaseCss(settings)
    this.activeThemeName = name

    if (themes.registerCss) {
      themes.registerCss(name, css)
    } else if (themes.register) {
      themes.register(name, {
        body: {
          "background-color": settings.theme === "dark" ? "#18181b" : "#ffffff",
          color: settings.theme === "dark" ? "#e4e4e7" : "#1c1917",
        },
      })
    }

    themes.select?.(name)
  }

  private createStage(container: HTMLElement, settings: ReaderSettings) {
    const stage = document.createElement("div")
    stage.style.width = `min(100%, ${settings.maxWidth}px)`
    stage.style.height = "100%"
    stage.style.margin = "0 auto"
    stage.style.position = "relative"
    container.replaceChildren(stage)
    this.stage = stage
    return stage
  }

  private updateStageWidth(settings: ReaderSettings) {
    if (this.stage) {
      this.stage.style.width = `min(100%, ${settings.maxWidth}px)`
    }
  }

  private attachContentHandlers(contents: Contents) {
    const doc = contents.document as Document | undefined

    if (!doc) {
      return
    }

    this.detachContentHandlers(doc)

    let touchStartX = 0
    let touchStartY = 0
    let touchStarted = false

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) {
        return
      }

      if (isEditableTarget(event.target)) {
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

      if (event.key === "ArrowLeft" || event.key === "PageUp") {
        event.preventDefault()
        void this.navigate("prev")
      } else if (event.key === "ArrowRight" || event.key === "PageDown") {
        event.preventDefault()
        void this.navigate("next")
      } else if (event.key === "Escape") {
        this.onEscape?.()
      }
    }

    const onTouchStart = (event: TouchEvent) => {
      const touch = event.touches[0]
      if (!touch) {
        return
      }
      touchStartX = touch.clientX
      touchStartY = touch.clientY
      touchStarted = true
    }

    const onTouchEnd = (event: TouchEvent) => {
      if (!touchStarted) {
        return
      }
      touchStarted = false
      const touch = event.changedTouches[0]
      if (!touch) {
        return
      }
      const deltaX = touch.clientX - touchStartX
      const deltaY = touch.clientY - touchStartY

      if (Math.abs(deltaX) >= 50 && Math.abs(deltaX) > Math.abs(deltaY)) {
        void this.navigate(deltaX < 0 ? "next" : "prev")
      }
    }

    const onClick = (event: MouseEvent) => {
      const target = event.target as Element | null
      const anchor = target?.closest?.("a")

      if (anchor) {
        const href = (anchor.getAttribute("href") ?? "").trim().toLowerCase()

        if (
          href.startsWith("http:") ||
          href.startsWith("https:") ||
          href.startsWith("//") ||
          href.startsWith("javascript:")
        ) {
          event.preventDefault()
          event.stopPropagation()
        }

        return
      }

      const selection = doc.getSelection()
      if (selection && !selection.isCollapsed) {
        return
      }

      const ranges = this.rangesByDoc.get(doc)
      if (!ranges || ranges.size === 0) {
        return
      }

      const noteId = hitTestHighlightRanges(
        doc,
        ranges,
        event.clientX,
        event.clientY
      )
      if (noteId) {
        event.preventDefault()
        event.stopPropagation()
        this.onHighlightClick?.(noteId)
      }
    }

    const onPointerDown = () => {
      this.onContentPointerDown?.()
    }

    doc.addEventListener("keydown", onKeyDown)
    doc.addEventListener("pointerdown", onPointerDown)
    doc.addEventListener("touchstart", onTouchStart, { passive: true })
    doc.addEventListener("touchend", onTouchEnd, { passive: true })
    doc.addEventListener("click", onClick, true)

    this.contentCleanups.set(doc, () => {
      doc.removeEventListener("keydown", onKeyDown)
      doc.removeEventListener("pointerdown", onPointerDown)
      doc.removeEventListener("touchstart", onTouchStart)
      doc.removeEventListener("touchend", onTouchEnd)
      doc.removeEventListener("click", onClick, true)
    })
  }

  private detachContentHandlers(doc: Document) {
    const cleanup = this.contentCleanups.get(doc)
    if (cleanup) {
      cleanup()
      this.contentCleanups.delete(doc)
    }
  }

  private attachRenditionListeners(rendition: Rendition) {
    rendition.on("relocated", this.handleRelocated)
    rendition.on("displayError", this.handleDisplayError)
    rendition.on("selected", this.handleSelected)

    const hooks = rendition.hooks as unknown as {
      content?: {
        register?: (callback: (contents: Contents) => void) => void
      }
    }

    hooks.content?.register?.((contents) => {
      this.attachContentHandlers(contents)
      this.setupHighlightsForContents(contents)
      // epubjs skips serialized (registerCss) themes during the first inject;
      // re-selecting after the content document exists applies the saved theme.
      const themes = rendition.themes as unknown as ThemeLike
      themes.select?.(this.activeThemeName)
    })
  }

  private getLoadedContents(): Contents[] {
    return this.rendition
      ? (this.rendition.getContents() as unknown as Contents[])
      : []
  }

  private setupHighlightsForContents(contents: Contents) {
    const doc = contents.document as Document | undefined
    if (doc) {
      ensureHighlightStyleElement(doc)
    }
    this.applyHighlightsForContents(contents)
  }

  private applyHighlightsForContents(contents: Contents) {
    const win = contents.window
    const doc = contents.document as Document | undefined
    if (!win || !doc) {
      return
    }

    const rangesById = new Map<string, Range>()
    for (const parsed of this.parsedHighlights) {
      if (parsed.spinePos !== contents.sectionIndex) {
        continue
      }
      try {
        const range = contents.range(parsed.cfi)
        if (range && !range.collapsed) {
          rangesById.set(parsed.id, range)
        }
      } catch {
        // Ignore CFI ranges that cannot be resolved in this section.
      }
    }

    this.rangesByDoc.set(doc, rangesById)
    setCssHighlights(win, NOTES_HIGHLIGHT_NAME, [...rangesById.values()])
  }

  private applyAllLoadedHighlights() {
    if (!this.rendition) {
      return
    }
    for (const contents of this.getLoadedContents()) {
      this.applyHighlightsForContents(contents)
    }
  }

  private clearAllEpubHighlights() {
    if (this.flashTimer !== null) {
      clearTimeout(this.flashTimer)
      this.flashTimer = null
    }
    for (const doc of this.rangesByDoc.keys()) {
      const win = doc.defaultView
      if (win) {
        deleteCssHighlights(win, NOTES_HIGHLIGHT_NAME)
        deleteCssHighlights(win, FLASH_HIGHLIGHT_NAME)
      }
    }
    this.rangesByDoc.clear()
  }

  private handleSelected = (cfiRange: string, contents: Contents) => {
    if (
      this.disposed ||
      typeof cfiRange !== "string" ||
      cfiRange.length === 0 ||
      !contents
    ) {
      return
    }

    const win = contents.window
    let range: Range
    try {
      range = contents.range(cfiRange)
    } catch {
      return
    }
    if (!range || range.collapsed) {
      return
    }

    const quote = range.toString()
    if (!quote.trim()) {
      win?.getSelection()?.removeAllRanges()
      return
    }

    if (quote.length > ANNOTATION_TEXT_MAX_LENGTH) {
      win?.getSelection()?.removeAllRanges()
      this.onSelectionError?.(READER_MESSAGES.selectionTooLong)
      return
    }

    let locationJson: string
    try {
      locationJson = serializeNoteLocation({ type: "epub", cfi: cfiRange })
    } catch {
      win?.getSelection()?.removeAllRanges()
      this.onSelectionError?.(READER_MESSAGES.locationTooLong)
      return
    }

    const frameEl = (win?.frameElement ?? null) as Element | null
    const rect = getRangeBoundingRectInMainWindow(range, frameEl)
    this.onTextSelected?.({
      locationType: "epub",
      locationJson,
      quote,
      rect,
    })
  }

  clearSelection(): void {
    try {
      for (const contents of this.getLoadedContents()) {
        try {
          contents.window?.getSelection()?.removeAllRanges()
        } catch {
          // Some frames may already be detached during teardown.
        }
      }
    } catch {
      // Rendition may be gone during teardown.
    }
  }

  setHighlights(items: readonly EngineHighlightItem[]): void {
    const next: Array<{ id: string; cfi: string; spinePos: number }> = []
    for (const item of items) {
      if (item.quote === null) {
        continue
      }
      const location = decodeNoteLocation(item.locationJson, "epub")
      if (location?.type !== "epub") {
        continue
      }
      try {
        const parsed = new EpubCFI(location.cfi)
        next.push({ id: item.id, cfi: location.cfi, spinePos: parsed.spinePos })
      } catch {
        // Ignore invalid CFI values from stored notes.
      }
    }
    this.parsedHighlights = next
    this.applyAllLoadedHighlights()
  }

  private createRendition(
    container: HTMLElement,
    settings: ReaderSettings
  ): Rendition | null {
    if (!this.book) {
      return null
    }

    const isScrolled = settings.flow === "scrolled"
    const options = {
      flow: isScrolled ? "scrolled-continuous" : "paginated",
      manager: isScrolled ? "continuous" : "default",
      spread: "none",
      width: "100%",
      height: "100%",
      allowScriptedContent: false,
      allowPopups: false,
    } as unknown as Parameters<Book["renderTo"]>[1]

    const rendition = this.book.renderTo(container, options)
    this.rendition = rendition
    this.attachRenditionListeners(rendition)
    this.applyRenditionTheme(rendition, settings)
    return rendition
  }

  private handleDisplayError = () => {
    this.resolveRelocatedWaiters(false)
  }

  private handleRelocated = (location: EpubLocationEvent) => {
    if (this.disposed) {
      return
    }

    const cfi = location?.start?.cfi
    if (typeof cfi === "string" && cfi.length > 0) {
      this.currentCfi = cfi
    }

    this.resolveRelocatedWaiters(true)

    if (!this.currentCfi) {
      return
    }

    const origin = this.expectedOrigin
    this.expectedOrigin = "layout"
    const percent = this.computePercent()

    this.updateSnapshot({
      phase: "ready",
      location: { type: "epub", cfi: this.currentCfi },
      percent,
      lastNavigation: origin,
      error: null,
    })

    this.applyAllLoadedHighlights()
  }

  private computePercent(): number | null {
    if (!this.book || !this.currentCfi) {
      return null
    }

    const locations = this.book.locations as unknown as LocationsLike | undefined

    if (!locations || typeof locations.length !== "function" || locations.length() === 0) {
      return null
    }

    try {
      const raw = locations.percentageFromCfi(this.currentCfi)

      if (typeof raw !== "number" || !Number.isFinite(raw)) {
        return null
      }

      return Math.min(100, Math.max(0, raw * 100))
    } catch {
      return null
    }
  }

  private async displayAndWait(target: string | undefined, timeoutMs: number) {
    const rendition = this.rendition
    if (!rendition || this.disposed) {
      return false
    }

    const waiter = this.createRelocatedWaiter(timeoutMs)
    let displayError = false

    const onDisplayError = () => {
      displayError = true
      waiter.resolve(false)
    }

    rendition.on("displayError", onDisplayError)

    try {
      const displayPromise = target
        ? rendition.display(target)
        : rendition.display()

      void displayPromise.catch(() => {
        displayError = true
        waiter.resolve(false)
      })

      const moved = await waiter.promise
      return moved && !displayError
    } finally {
      rendition.off("displayError", onDisplayError)
    }
  }

  private startLocationsGeneration() {
    if (this.locationsStarted || !this.book) {
      return
    }

    this.locationsStarted = true
    const locations = this.book.locations as unknown as LocationsLike | undefined

    if (!locations || typeof locations.generate !== "function") {
      return
    }

    if (typeof locations.pause === "number") {
      locations.pause = 0
    }

    void locations
      .generate(1600)
      .then(() => {
        if (this.disposed || !this.currentCfi) {
          return
        }

        const percent = this.computePercent()
        this.updateSnapshot({
          percent,
          lastNavigation: "layout",
        })
      })
      .catch(() => {
        // Locations are an optimization; reading and CFI resume still work.
      })
  }

  async mount(
    container: HTMLElement,
    initialLocation: ReaderLocation | null,
    settings: ReaderSettings
  ): Promise<void> {
    this.container = container
    this.settings = settings
    this.disposed = false

    try {
      const buffer = await this.blob.arrayBuffer()
      if (this.disposed) {
        return
      }

      // Reading only the central directory rejects a damaged archive immediately;
      // epubjs can otherwise leave its open promise pending forever.
      try {
        unzipSync(new Uint8Array(buffer), { filter: () => false })
      } catch {
        this.fail(READER_MESSAGES.epubCorrupt)
        return
      }

      const book = ePub(buffer)
      this.book = book
      await this.waitForBookOpen(book)

      if (this.disposed) {
        return
      }

      const navigation = await book.loaded.navigation
      if (this.disposed) {
        return
      }

      const toc = mapToc(navigation?.toc)
      this.registerSectionPolicy(book)

      this.updateSnapshot({
        phase: "restoring",
        toc,
        location: null,
        percent: null,
        lastNavigation: "restore",
        error: null,
      })

      const stage = this.createStage(container, settings)
      const rendition = this.createRendition(stage, settings)
      if (!rendition) {
        this.fail(READER_MESSAGES.epubCorrupt)
        return
      }

      this.expectedOrigin = "restore"
      let restored = false
      const targetCfi =
        initialLocation?.type === "epub" ? initialLocation.cfi : null

      if (targetCfi) {
        restored = await this.displayAndWait(
          targetCfi,
          EPUB_DISPLAY_TIMEOUT_MS
        )
      }

      if (!restored) {
        if (this.disposed) {
          return
        }
        this.expectedOrigin = "restore"
        await this.displayAndWait(undefined, EPUB_DISPLAY_TIMEOUT_MS)
      }

      if (this.disposed) {
        return
      }

      if (!this.currentCfi) {
        this.fail(READER_MESSAGES.epubCorrupt)
        return
      }

      this.updateSnapshot({
        phase: "ready",
        location: { type: "epub", cfi: this.currentCfi },
        percent: this.computePercent(),
        lastNavigation: "restore",
        error: null,
      })

      this.startLocationsGeneration()
    } catch {
      if (!this.disposed) {
        this.fail(READER_MESSAGES.epubCorrupt)
      }
    }
  }

  private async navigate(direction: "next" | "prev") {
    const rendition = this.rendition

    if (!rendition || this.disposed) {
      return
    }

    this.expectedOrigin = "user"
    const waiter = this.createRelocatedWaiter(1500)

    try {
      await (direction === "next" ? rendition.next() : rendition.prev())
    } catch {
      // The boundary of the book can reject or emit displayError.
    }

    const moved = await waiter.promise

    if (this.disposed) {
      return
    }

    if (!moved && this.currentCfi && this.snapshot.phase === "ready") {
      this.updateSnapshot({
        location: { type: "epub", cfi: this.currentCfi },
        percent: this.computePercent(),
        lastNavigation: "user",
      })
    }

    this.expectedOrigin = "layout"
  }

  async next(): Promise<void> {
    await this.navigate("next")
  }

  async prev(): Promise<void> {
    await this.navigate("prev")
  }

  async goTo(target: ReaderTarget): Promise<void> {
    if (this.disposed) {
      return
    }

    if (target.type !== "epub") {
      throw new Error("Unsupported EPUB target.")
    }

    const targetRef = "cfi" in target ? target.cfi : target.href
    this.expectedOrigin = "user"

    let moved = await this.displayAndWait(targetRef, EPUB_DISPLAY_TIMEOUT_MS)

    if (!moved && !this.disposed) {
      this.expectedOrigin = "user"
      moved = await this.displayAndWait(undefined, EPUB_DISPLAY_TIMEOUT_MS)
    }

    if (!moved && !this.disposed && this.currentCfi) {
      this.updateSnapshot({
        location: { type: "epub", cfi: this.currentCfi },
        percent: this.computePercent(),
        lastNavigation: "user",
      })
    }

    this.expectedOrigin = "layout"
  }

  async reveal(locationJson: string, flash: boolean): Promise<void> {
    if (
      this.disposed ||
      !this.rendition ||
      !this.book ||
      this.snapshot.phase !== "ready"
    ) {
      return
    }

    const base = decodeLocation(locationJson, "epub")
    if (!base || base.type !== "epub") {
      return
    }

    const cfi = base.cfi
    const rendition = this.rendition
    this.expectedOrigin = "user"

    let timer: ReturnType<typeof setTimeout> | undefined
    const outcome = await Promise.race([
      rendition.display(cfi).then(
        () => true,
        () => false
      ),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), 8000)
      }),
    ]).finally(() => {
      if (timer !== undefined) {
        clearTimeout(timer)
      }
    })

    if (this.disposed) {
      return
    }

    if (outcome === false) {
      const sectionHref = (
        this.book.spine as unknown as {
          get?: (target: string) => { href?: string } | undefined
        }
      ).get?.(cfi)?.href

      if (typeof sectionHref === "string" && sectionHref.length > 0) {
        this.expectedOrigin = "user"
        await rendition.display(sectionHref).catch(() => undefined)
      }
    }

    if (this.disposed) {
      return
    }

    this.applyAllLoadedHighlights()

    if (this.flashTimer !== null) {
      clearTimeout(this.flashTimer)
      this.flashTimer = null
    }
    for (const doc of this.rangesByDoc.keys()) {
      const win = doc.defaultView
      if (win) {
        deleteCssHighlights(win, FLASH_HIGHLIGHT_NAME)
      }
    }

    if (flash) {
      let cfiObj: EpubCFI | null = null
      try {
        cfiObj = new EpubCFI(cfi)
      } catch {
        cfiObj = null
      }

      if (cfiObj) {
        const contents = this.getLoadedContents().find(
          (candidate) => candidate.sectionIndex === cfiObj.spinePos
        )
        if (contents) {
          try {
            const range = contents.range(cfi)
            const win = contents.window
            if (range && !range.collapsed && win) {
              setCssHighlights(win, FLASH_HIGHLIGHT_NAME, [range])
              const flashTimer = setTimeout(() => {
                deleteCssHighlights(win, FLASH_HIGHLIGHT_NAME)
                if (this.flashTimer === flashTimer) {
                  this.flashTimer = null
                }
              }, HIGHLIGHT_DURATION_MS)
              this.flashTimer = flashTimer
            }
          } catch {
            // Flash is best-effort; the location was still displayed.
          }
        }
      }
    }
  }

  async applySettings(nextSettings: ReaderSettings): Promise<void> {
    if (this.disposed || !this.book || !this.container) {
      return
    }

    const previous = this.settings
    const flowChanged = previous?.flow !== nextSettings.flow
    this.settings = nextSettings

    if (!flowChanged) {
      this.updateSnapshot({ phase: "restoring", lastNavigation: "layout" })
      const rendition = this.rendition

      if (rendition) {
        this.expectedOrigin = "layout"
        this.updateStageWidth(nextSettings)
        this.applyRenditionTheme(rendition, nextSettings)
        const target = this.currentCfi ?? undefined
        await this.displayAndWait(target, 5000)
      }

      if (this.disposed) {
        return
      }

      this.updateSnapshot({
        phase: "ready",
        location: this.currentCfi
          ? { type: "epub", cfi: this.currentCfi }
          : null,
        percent: this.computePercent(),
        lastNavigation: "layout",
      })
      return
    }

    this.updateSnapshot({ phase: "restoring", lastNavigation: "layout" })
    const savedCfi = this.currentCfi

    if (this.rendition) {
      this.rendition.off("relocated", this.handleRelocated)
      this.rendition.off("displayError", this.handleDisplayError)
      this.rendition.off("selected", this.handleSelected)
      this.clearAllEpubHighlights()
      try {
        this.rendition.destroy()
      } catch {
        // Rendition may already be torn down.
      }
      this.rendition = null
    }

    for (const doc of [...this.contentCleanups.keys()]) {
      this.detachContentHandlers(doc)
    }

    this.expectedOrigin = "layout"
    const stage = this.createStage(this.container, nextSettings)
    const rendition = this.createRendition(stage, nextSettings)
    if (!rendition) {
      this.fail(READER_MESSAGES.epubCorrupt)
      return
    }

    if (savedCfi) {
      await this.displayAndWait(savedCfi, EPUB_DISPLAY_TIMEOUT_MS)
    } else {
      await this.displayAndWait(undefined, EPUB_DISPLAY_TIMEOUT_MS)
    }

    if (this.disposed) {
      return
    }

    this.updateSnapshot({
      phase: "ready",
      location: this.currentCfi
        ? { type: "epub", cfi: this.currentCfi }
        : null,
      percent: this.computePercent(),
      lastNavigation: "layout",
    })
  }

  async destroy(): Promise<void> {
    if (this.disposed) {
      return
    }

    this.disposed = true
    this.resolveRelocatedWaiters(false)
    this.clearAllEpubHighlights()

    for (const doc of [...this.contentCleanups.keys()]) {
      this.detachContentHandlers(doc)
    }

    if (this.rendition) {
      this.rendition.off("relocated", this.handleRelocated)
      this.rendition.off("displayError", this.handleDisplayError)
      this.rendition.off("selected", this.handleSelected)
      try {
        this.rendition.destroy()
      } catch {
        // Ignore teardown errors.
      }
      this.rendition = null
    }

    if (this.book) {
      try {
        this.book.destroy()
      } catch {
        // Ignore teardown errors.
      }
      this.book = null
    }

    this.container?.replaceChildren()
    this.container = null
    this.stage = null
    this.listeners.clear()
  }
}
