import {
  GlobalWorkerOptions,
  TextLayer,
  getDocument,
  type PDFDocumentLoadingTask,
  type PDFDocumentProxy,
  type RenderTask,
} from "pdfjs-dist"
import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url"
import rendererSrc from "pdfjs-dist/build/pdf.renderer.min.mjs?url"

import {
  ANNOTATION_TEXT_MAX_LENGTH,
  decodeNoteLocation,
} from "@/lib/reader/annotation-location"
import {
  PROGRESS_MAX_LOCATION_LENGTH,
  PDF_OPEN_TIMEOUT_MS,
} from "@/lib/reader/config"
import {
  FLASH_HIGHLIGHT_NAME,
  HIGHLIGHT_DURATION_MS,
  NOTES_HIGHLIGHT_NAME,
  deleteCssHighlights,
  getRangeBoundingRectInMainWindow,
  hitTestHighlightRanges,
  setCssHighlights,
} from "@/lib/reader/css-highlights"
import { decodeLocation } from "@/lib/reader/location-codec"
import { READER_MESSAGES } from "@/lib/reader/messages"
import { READER_PALETTES } from "@/lib/reader/reader-theme"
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

GlobalWorkerOptions.workerSrc = workerSrc
GlobalWorkerOptions.rendererSrc = rendererSrc

type OutlineNode = {
  title: string
  dest?: string | unknown[] | null
  url?: string | null
  items?: OutlineNode[]
}

export type PdfEngineOptions = {
  blob: Blob
  onTextSelected?: (selection: ReaderTextSelection) => void
  onHighlightClick?: (noteId: string) => void
  onSelectionError?: (message: string) => void
}

function clampPage(page: number, total: number) {
  if (!Number.isFinite(page)) {
    return 1
  }

  return Math.min(Math.max(1, Math.trunc(page)), total)
}

export function computePdfPercent(page: number, totalPages: number) {
  return totalPages > 1 ? ((page - 1) / (totalPages - 1)) * 100 : 0
}

export class PdfEngine implements ReaderEngine {
  private readonly blob: Blob
  private readonly onTextSelected?: (selection: ReaderTextSelection) => void
  private readonly onHighlightClick?: (noteId: string) => void
  private readonly onSelectionError?: (message: string) => void
  private container: HTMLElement | null = null
  private wrapper: HTMLDivElement | null = null
  private pageBox: HTMLDivElement | null = null
  private canvas: HTMLCanvasElement | null = null
  private textLayerDiv: HTMLDivElement | null = null
  private activeTextLayer: TextLayer | null = null
  private highlights: readonly EngineHighlightItem[] = []
  private pdfRanges = new Map<string, Range>()
  private selectionTimer: ReturnType<typeof setTimeout> | null = null
  private flashTimer: ReturnType<typeof setTimeout> | null = null
  private loadingTask: PDFDocumentLoadingTask | null = null
  private pdfDoc: PDFDocumentProxy | null = null
  private numPages = 0
  private currentPage = 1
  private settings: ReaderSettings | null = null
  private disposed = false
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
  private renderSeq = 0
  private renderChain: Promise<void> = Promise.resolve()
  private renderTask: RenderTask | null = null
  private resizeObserver: ResizeObserver | null = null
  private resizeTimer: ReturnType<typeof setTimeout> | null = null

  constructor(options: PdfEngineOptions) {
    this.blob = options.blob
    this.onTextSelected = options.onTextSelected
    this.onHighlightClick = options.onHighlightClick
    this.onSelectionError = options.onSelectionError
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

  private location(): ReaderLocation {
    return { type: "pdf", page: this.currentPage }
  }

  private currentPercent() {
    return computePdfPercent(this.currentPage, this.numPages)
  }

  private async loadOutline(
    doc: PDFDocumentProxy,
    items: OutlineNode[] | null | undefined
  ): Promise<TocItem[]> {
    if (!Array.isArray(items)) {
      return []
    }

    const result: TocItem[] = []

    for (const item of items) {
      const label = String(item.title ?? "").trim() || "Section"
      const children = await this.loadOutline(doc, item.items)
      let page: number | null = null

      try {
        let dest = item.dest

        if (typeof dest === "string") {
          dest = await doc.getDestination(dest)
        }

        if (Array.isArray(dest) && dest.length > 0) {
          const ref = dest[0]
          if (ref !== null && typeof ref === "object") {
            const pageIndex = await doc.getPageIndex(ref as never)
            page = clampPage(pageIndex + 1, this.numPages)
          }
        }
      } catch {
        page = null
      }

      if (page !== null) {
        result.push({
          label,
          target: { type: "pdf", page },
          children,
        })
      }
    }

    return result
  }

  private applyPalette() {
    if (!this.wrapper || !this.settings) {
      return
    }

    const palette = READER_PALETTES[this.settings.theme]
    this.wrapper.style.backgroundColor = palette.background
  }

  private async renderPage(seq: number): Promise<void> {
    if (
      this.disposed ||
      seq !== this.renderSeq ||
      !this.pdfDoc ||
      !this.canvas ||
      !this.wrapper ||
      !this.pageBox
    ) {
      return
    }

    try {
      if (this.renderTask) {
        this.renderTask.cancel()
        try {
          await this.renderTask.promise
        } catch {
          // Cancellation is expected when navigating quickly.
        }
        this.renderTask = null
      }

      if (this.disposed || seq !== this.renderSeq) {
        return
      }

      try {
        this.activeTextLayer?.cancel()
      } catch {
        // Text layer may already be cancelled.
      }
      this.activeTextLayer = null
      this.textLayerDiv = null
      for (const element of Array.from(
        this.pageBox.querySelectorAll(":scope > .textLayer")
      )) {
        element.remove()
      }

      const win = this.pageBox.ownerDocument.defaultView
      if (win) {
        deleteCssHighlights(win, NOTES_HIGHLIGHT_NAME)
        deleteCssHighlights(win, FLASH_HIGHLIGHT_NAME)
      }
      this.pdfRanges.clear()
      if (this.flashTimer !== null) {
        clearTimeout(this.flashTimer)
        this.flashTimer = null
      }

      const page = await this.pdfDoc.getPage(this.currentPage)

      if (this.disposed || seq !== this.renderSeq) {
        return
      }

      const baseViewport = page.getViewport({ scale: 1 })
      const availWidth = Math.max(200, this.wrapper.clientWidth - 24)
      const availHeight = Math.max(200, this.wrapper.clientHeight - 24)
      const fitWidth = availWidth / baseViewport.width
      const fitPage = Math.min(
        availWidth / baseViewport.width,
        availHeight / baseViewport.height
      )
      const baseScale =
        this.settings?.zoomMode === "fitPage" ? fitPage : fitWidth
      const safeScale = Number.isFinite(baseScale) && baseScale > 0 ? baseScale : 1
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const viewport = page.getViewport({ scale: safeScale * dpr })

      this.canvas.width = Math.max(1, Math.floor(viewport.width))
      this.canvas.height = Math.max(1, Math.floor(viewport.height))
      this.canvas.style.width = `${Math.floor(baseViewport.width * safeScale)}px`
      this.canvas.style.height = `${Math.floor(baseViewport.height * safeScale)}px`
      this.canvas.style.display = "block"
      this.pageBox.style.width = this.canvas.style.width
      this.pageBox.style.height = this.canvas.style.height

      const textContentPromise = page.getTextContent().catch(() => null)

      const renderTask = page.render({ canvas: this.canvas, viewport })
      this.renderTask = renderTask

      try {
        await renderTask.promise
      } catch (error) {
        if (
          error instanceof Error &&
          error.name === "RenderingCancelledException"
        ) {
          return
        }
        throw error
      } finally {
        if (this.renderTask === renderTask) {
          this.renderTask = null
        }
      }

      if (this.disposed || seq !== this.renderSeq || !this.pageBox) {
        return
      }

      let tlDiv: HTMLDivElement | null = null
      try {
        const textContent = await textContentPromise
        if (
          textContent &&
          !this.disposed &&
          seq === this.renderSeq &&
          this.pageBox
        ) {
          const pageBox = this.pageBox
          for (const element of Array.from(
            pageBox.querySelectorAll(":scope > .textLayer")
          )) {
            element.remove()
          }
          this.textLayerDiv = null

          const div = pageBox.ownerDocument.createElement("div")
          div.className = "textLayer"
          tlDiv = div
          const layerViewport = page.getViewport({ scale: safeScale })
          const userUnit = layerViewport.userUnit || 1
          div.style.setProperty("--scale-factor", String(safeScale))
          div.style.setProperty("--user-unit", String(userUnit))
          div.style.setProperty(
            "--total-scale-factor",
            String(safeScale * userUnit)
          )
          div.style.setProperty("--scale-round-x", "1px")
          div.style.setProperty("--scale-round-y", "1px")
          pageBox.appendChild(div)

          const textLayer = new TextLayer({
            textContentSource: textContent,
            container: div,
            viewport: layerViewport,
          })
          this.activeTextLayer = textLayer
          try {
            await textLayer.render()
          } finally {
            if (this.activeTextLayer === textLayer) {
              this.activeTextLayer = null
            }
          }

          if (
            !this.disposed &&
            seq === this.renderSeq &&
            div.parentElement === pageBox
          ) {
            this.textLayerDiv = div
            tlDiv = null
            this.applyPdfHighlights()
          } else {
            div.remove()
            tlDiv = null
          }
        }
      } catch {
        // Text layer errors/cancellation must never fail canvas reading.
        tlDiv?.remove()
        tlDiv = null
      }

      if (!this.disposed && seq === this.renderSeq && this.pdfDoc) {
        const neighbors = [this.currentPage - 1, this.currentPage + 1]
        for (const neighbor of neighbors) {
          if (neighbor >= 1 && neighbor <= this.numPages) {
            void this.pdfDoc.getPage(neighbor).catch(() => undefined)
          }
        }
      }
    } catch {
      if (!this.disposed && seq === this.renderSeq) {
        this.updateSnapshot({
          phase: "error",
          error: READER_MESSAGES.pdfCorrupt,
          lastNavigation: "layout",
        })
      }
    }
  }

  private enqueueRender(): Promise<void> {
    if (this.disposed) {
      return Promise.resolve()
    }

    try {
      this.activeTextLayer?.cancel()
    } catch {
      // Text layer may already be cancelled.
    }

    this.renderSeq += 1
    const seq = this.renderSeq
    const run = this.renderChain
      .catch(() => undefined)
      .then(() => this.renderPage(seq))

    this.renderChain = run.catch(() => undefined)
    return run
  }

  private observeResize() {
    if (!this.wrapper || typeof ResizeObserver === "undefined") {
      return
    }

    this.resizeObserver = new ResizeObserver(() => {
      if (this.resizeTimer !== null) {
        clearTimeout(this.resizeTimer)
      }

      this.resizeTimer = setTimeout(() => {
        this.resizeTimer = null

        if (this.disposed || !this.pdfDoc) {
          return
        }

        this.updateSnapshot({
          lastNavigation: "layout",
          location: this.location(),
          percent: this.currentPercent(),
        })
        void this.enqueueRender()
      }, 150)
    })

    this.resizeObserver.observe(this.wrapper)
  }

  async mount(
    container: HTMLElement,
    initialLocation: ReaderLocation | null,
    settings: ReaderSettings
  ): Promise<void> {
    this.container = container
    this.settings = settings
    this.disposed = false

    const wrapper = document.createElement("div")
    wrapper.style.width = "100%"
    wrapper.style.height = "100%"
    wrapper.style.overflow = "auto"
    wrapper.style.display = "flex"
    wrapper.style.justifyContent = "center"
    wrapper.style.alignItems = "flex-start"
    wrapper.style.padding = "12px"
    wrapper.style.boxSizing = "border-box"

    const pageBox = document.createElement("div")
    pageBox.style.position = "relative"
    pageBox.style.flexShrink = "0"
    pageBox.style.boxShadow = "0 2px 16px rgba(0,0,0,0.18)"

    const canvas = document.createElement("canvas")
    canvas.style.display = "block"
    pageBox.appendChild(canvas)
    wrapper.appendChild(pageBox)
    container.replaceChildren(wrapper)
    this.wrapper = wrapper
    this.pageBox = pageBox
    this.canvas = canvas
    this.applyPalette()

    wrapper.ownerDocument.addEventListener(
      "selectionchange",
      this.handleSelectionChange
    )
    wrapper.addEventListener("click", this.handleWrapperClick)

    try {
      const buffer = await this.blob.arrayBuffer()
      if (this.disposed) {
        return
      }

      const loadingTask = getDocument({
        data: new Uint8Array(buffer),
        cMapUrl: "/pdfjs/cmaps/",
        cMapPacked: true,
        standardFontDataUrl: "/pdfjs/standard_fonts/",
        wasmUrl: "/pdfjs/wasm/",
        iccUrl: "/pdfjs/iccs/",
      })
      this.loadingTask = loadingTask

      let timeoutHandle: ReturnType<typeof setTimeout> | null = null
      const timeoutPromise = new Promise<never>((_, reject) => {
        timeoutHandle = setTimeout(() => {
          reject(new Error(READER_MESSAGES.pdfCorrupt))
        }, PDF_OPEN_TIMEOUT_MS)
      })

      let pdfDoc: PDFDocumentProxy
      try {
        pdfDoc = await Promise.race([loadingTask.promise, timeoutPromise])
      } finally {
        if (timeoutHandle !== null) {
          clearTimeout(timeoutHandle)
        }
      }

      if (this.disposed) {
        await loadingTask.destroy().catch(() => undefined)
        return
      }

      this.pdfDoc = pdfDoc
      this.numPages = pdfDoc.numPages
      const outline = await pdfDoc.getOutline().catch(() => null)
      const toc = await this.loadOutline(pdfDoc, outline as OutlineNode[] | null)

      if (this.disposed) {
        return
      }

      this.currentPage =
        initialLocation?.type === "pdf"
          ? clampPage(initialLocation.page, this.numPages)
          : 1

      this.observeResize()
      this.updateSnapshot({
        phase: "restoring",
        toc,
        location: this.location(),
        percent: this.currentPercent(),
        lastNavigation: "restore",
        error: null,
      })

      await this.enqueueRender()

      if (this.disposed) {
        return
      }

      if (this.snapshot.phase === "error") {
        return
      }

      this.updateSnapshot({
        phase: "ready",
        location: this.location(),
        percent: this.currentPercent(),
        lastNavigation: "restore",
        error: null,
      })
    } catch (error) {
      if (this.disposed) {
        return
      }

      const name = error instanceof Error ? error.name : ""

      if (this.loadingTask) {
        await this.loadingTask.destroy().catch(() => undefined)
        this.loadingTask = null
      }

      this.updateSnapshot({
        phase: "error",
        error:
          name === "PasswordException"
            ? READER_MESSAGES.pdfPassword
            : READER_MESSAGES.pdfCorrupt,
        lastNavigation: "layout",
      })
    }
  }

  private handleSelectionChange = (): void => {
    const container = this.textLayerDiv
    if (this.disposed || !container) {
      return
    }

    const doc = container.ownerDocument
    const selection = doc.getSelection()
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
      return
    }

    const range = selection.getRangeAt(0)
    if (!container.contains(range.commonAncestorContainer)) {
      return
    }

    if (this.selectionTimer !== null) {
      clearTimeout(this.selectionTimer)
    }
    this.selectionTimer = setTimeout(() => {
      this.selectionTimer = null
      this.capturePdfSelection()
    }, 80)
  }

  private capturePdfSelection(): void {
    if (this.disposed || !this.textLayerDiv) {
      return
    }

    const container = this.textLayerDiv
    const doc = container.ownerDocument
    const selection = doc.getSelection()
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
      return
    }

    const range = selection.getRangeAt(0)
    if (!container.contains(range.commonAncestorContainer)) {
      return
    }

    let offsets: { start: number; end: number }
    try {
      offsets = computeRangeCharOffsets(container, range, doc)
    } catch {
      return
    }
    if (offsets.end <= offsets.start) {
      return
    }

    const quote = range.toString()
    if (!quote.trim()) {
      return
    }
    if (quote.length > ANNOTATION_TEXT_MAX_LENGTH) {
      selection.removeAllRanges()
      this.onSelectionError?.(READER_MESSAGES.selectionTooLong)
      return
    }

    const locationJson = JSON.stringify({
      type: "pdf",
      page: this.currentPage,
      start: offsets.start,
      end: offsets.end,
    })
    if (locationJson.length > PROGRESS_MAX_LOCATION_LENGTH) {
      selection.removeAllRanges()
      this.onSelectionError?.(READER_MESSAGES.locationTooLong)
      return
    }

    const rect = getRangeBoundingRectInMainWindow(range, null)
    this.onTextSelected?.({
      locationType: "pdf",
      locationJson,
      quote,
      rect,
    })
  }

  clearSelection(): void {
    try {
      const doc =
        this.textLayerDiv?.ownerDocument ??
        this.wrapper?.ownerDocument ??
        (typeof document !== "undefined" ? document : null)
      doc?.getSelection()?.removeAllRanges()
    } catch {
      // The document may already be gone during teardown.
    }
  }

  private applyPdfHighlights(): void {
    const container = this.textLayerDiv
    const rangesById = new Map<string, Range>()
    const win = container?.ownerDocument.defaultView ?? null

    if (container) {
      for (const item of this.highlights) {
        if (item.quote === null) {
          continue
        }
        const location = decodeNoteLocation(item.locationJson, "pdf")
        if (location?.type !== "pdf" || location.page !== this.currentPage) {
          continue
        }
        const range = resolveCharRange(
          container,
          location.start,
          location.end,
          container.ownerDocument
        )
        if (range) {
          rangesById.set(item.id, range)
        }
      }
    }

    this.pdfRanges = rangesById
    if (win) {
      setCssHighlights(win, NOTES_HIGHLIGHT_NAME, [...rangesById.values()])
    }
  }

  setHighlights(items: readonly EngineHighlightItem[]): void {
    this.highlights = [...items]
    this.applyPdfHighlights()
  }

  private handleWrapperClick = (event: MouseEvent): void => {
    if (!this.textLayerDiv || this.pdfRanges.size === 0) {
      return
    }

    const doc = this.textLayerDiv.ownerDocument
    const selection = doc.getSelection()
    if (selection && !selection.isCollapsed) {
      return
    }

    const noteId = hitTestHighlightRanges(
      doc,
      this.pdfRanges,
      event.clientX,
      event.clientY
    )
    if (noteId) {
      this.onHighlightClick?.(noteId)
    }
  }

  async reveal(locationJson: string, flash: boolean): Promise<void> {
    const base = decodeLocation(locationJson, "pdf")
    if (!base || base.type !== "pdf" || this.disposed) {
      return
    }

    await this.goTo({ type: "pdf", page: base.page })

    if (this.disposed) {
      return
    }

    const wrapper = this.wrapper
    if (!wrapper) {
      return
    }

    const doc = this.textLayerDiv?.ownerDocument ?? wrapper.ownerDocument
    const win = doc.defaultView
    if (!win) {
      return
    }

    const anchor = decodeNoteLocation(locationJson, "pdf")
    const range =
      anchor?.type === "pdf" && this.textLayerDiv
        ? resolveCharRange(
            this.textLayerDiv,
            anchor.start,
            anchor.end,
            doc
          )
        : null

    if (range) {
      const rect = range.getBoundingClientRect()
      const wrapperRect = wrapper.getBoundingClientRect()
      const maxScrollTop = Math.max(
        0,
        wrapper.scrollHeight - wrapper.clientHeight
      )
      const targetTop = Math.min(
        maxScrollTop,
        Math.max(
          0,
          wrapper.scrollTop +
            (rect.top - wrapperRect.top) -
            wrapper.clientHeight * 0.25
        )
      )
      wrapper.scrollTo({ top: targetTop, behavior: "auto" })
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

  private async navigateTo(page: number, origin: NavigationOrigin) {
    if (this.disposed || !this.pdfDoc) {
      return
    }

    const target = clampPage(page, this.numPages)

    if (target === this.currentPage) {
      return
    }

    this.currentPage = target
    this.updateSnapshot({
      phase: "ready",
      location: this.location(),
      percent: this.currentPercent(),
      lastNavigation: origin,
      error: null,
    })
    await this.enqueueRender()
  }

  async next(): Promise<void> {
    await this.navigateTo(this.currentPage + 1, "user")
  }

  async prev(): Promise<void> {
    await this.navigateTo(this.currentPage - 1, "user")
  }

  async goTo(target: ReaderTarget): Promise<void> {
    if (target.type !== "pdf") {
      throw new Error("Unsupported PDF target.")
    }

    await this.navigateTo(target.page, "user")
  }

  async applySettings(nextSettings: ReaderSettings): Promise<void> {
    if (this.disposed) {
      return
    }

    const changedZoom = this.settings?.zoomMode !== nextSettings.zoomMode
    this.settings = nextSettings
    this.applyPalette()

    if (changedZoom && this.pdfDoc) {
      this.updateSnapshot({
        phase: "restoring",
        lastNavigation: "layout",
      })
      await this.enqueueRender()
      if (this.disposed) {
        return
      }
      this.updateSnapshot({
        phase: "ready",
        location: this.location(),
        percent: this.currentPercent(),
        lastNavigation: "layout",
      })
    } else {
      this.updateSnapshot({
        lastNavigation: "layout",
        location: this.location(),
        percent: this.currentPercent(),
      })
    }
  }

  async destroy(): Promise<void> {
    if (this.disposed) {
      return
    }

    this.disposed = true
    this.renderSeq += 1

    if (this.resizeTimer !== null) {
      clearTimeout(this.resizeTimer)
      this.resizeTimer = null
    }
    if (this.selectionTimer !== null) {
      clearTimeout(this.selectionTimer)
      this.selectionTimer = null
    }
    if (this.flashTimer !== null) {
      clearTimeout(this.flashTimer)
      this.flashTimer = null
    }

    const wrapper = this.wrapper
    const doc = wrapper?.ownerDocument ?? null
    const win = doc?.defaultView ?? null
    if (doc && wrapper) {
      doc.removeEventListener(
        "selectionchange",
        this.handleSelectionChange
      )
      wrapper.removeEventListener("click", this.handleWrapperClick)
    }
    try {
      this.activeTextLayer?.cancel()
    } catch {
      // Text layer may already be cancelled.
    }
    this.activeTextLayer = null
    if (win) {
      deleteCssHighlights(win, NOTES_HIGHLIGHT_NAME)
      deleteCssHighlights(win, FLASH_HIGHLIGHT_NAME)
    }
    this.pdfRanges.clear()
    this.textLayerDiv = null
    this.pageBox = null

    this.resizeObserver?.disconnect()
    this.resizeObserver = null

    if (this.renderTask) {
      this.renderTask.cancel()
      this.renderTask = null
    }

    const loadingTask = this.loadingTask
    this.loadingTask = null
    this.pdfDoc = null

    if (loadingTask) {
      await loadingTask.destroy().catch(() => undefined)
    }

    wrapper?.remove()
    this.wrapper = null
    this.canvas = null
    this.container?.replaceChildren()
    this.container = null
    this.listeners.clear()
  }
}
