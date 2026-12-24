import type { BookFormat } from "@/lib/book-format"

export type { BookFormat }

export type ReaderLocation =
  | { type: "epub"; cfi: string }
  | { type: "pdf"; page: number }
  | { type: "fb2"; sectionIndex: number; scrollRatio: number }

export type ReaderTarget = ReaderLocation | { type: "epub"; href: string }

export type TocItem = {
  label: string
  target: ReaderTarget
  children: TocItem[]
}

export type ReaderSettings = {
  theme: "light" | "sepia" | "dark"
  fontFamily: "georgia" | "serif" | "sans"
  fontSize: number
  lineHeight: number
  maxWidth: number
  flow: "paginated" | "scrolled"
  zoomMode: "fitWidth" | "fitPage"
}

export type ReaderPhase = "mounting" | "restoring" | "ready" | "error"

export type NavigationOrigin = "restore" | "user" | "layout"

export type ReaderSnapshot = {
  revision: number
  phase: ReaderPhase
  location: ReaderLocation | null
  percent: number | null
  toc: TocItem[]
  lastNavigation: NavigationOrigin
  error: string | null
}

export type ReaderTextSelection = {
  locationType: BookFormat
  locationJson: string
  quote: string
  rect: {
    top: number
    left: number
    right: number
    bottom: number
    width: number
    height: number
  }
}

export type EngineHighlightItem = {
  id: string
  locationJson: string
  quote: string | null
}

export interface ReaderEngine {
  mount(
    container: HTMLElement,
    initialLocation: ReaderLocation | null,
    settings: ReaderSettings
  ): Promise<void>

  goTo(target: ReaderTarget): Promise<void>
  next(): Promise<void>
  prev(): Promise<void>
  setHighlights(items: readonly EngineHighlightItem[]): void
  reveal(locationJson: string, flash: boolean): Promise<void>
  clearSelection(): void

  getSnapshot(): ReaderSnapshot
  subscribe(listener: () => void): () => void

  applySettings(settings: ReaderSettings): Promise<void>
  destroy(): Promise<void>
}
