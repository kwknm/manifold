import * as React from "react"
import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import {
  ReaderError,
  ReaderLargeFile,
  ReaderUnsupported,
} from "@/components/reader/reader-error"
import { ReaderShell } from "@/components/reader/reader-shell"
import { READER_MESSAGES } from "@/lib/reader/messages"
import { DEFAULT_READER_SETTINGS } from "@/lib/reader/settings-storage"
import type {
  ReaderEngine,
  ReaderSnapshot,
  ReaderTarget,
} from "@/lib/reader/types"

const target: ReaderTarget = { type: "epub", href: "chapter-1.xhtml" }

const snapshot = (overrides: Partial<ReaderSnapshot> = {}): ReaderSnapshot => ({
  revision: 1,
  phase: "ready",
  location: { type: "epub", cfi: "epubcfi(/6/2!/4/2)" },
  percent: 42.5,
  toc: [
    {
      label: "Chapter 1",
      target,
      children: [
        { label: "Nested", target: { type: "epub", href: "nested.xhtml" }, children: [] },
      ],
    },
  ],
  lastNavigation: "restore",
  error: null,
  ...overrides,
})

const fakeEngine = (): ReaderEngine => ({
  mount: vi.fn(async () => undefined),
  goTo: vi.fn(async () => undefined),
  next: vi.fn(async () => undefined),
  prev: vi.fn(async () => undefined),
  getSnapshot: () => snapshot(),
  subscribe: () => () => undefined,
  applySettings: vi.fn(async () => undefined),
  setHighlights: vi.fn(),
  reveal: vi.fn(async () => undefined),
  clearSelection: vi.fn(),
  destroy: vi.fn(async () => undefined),
})

function renderShell(overrides: Partial<React.ComponentProps<typeof ReaderShell>> = {}) {
  const props: React.ComponentProps<typeof ReaderShell> = {
    title: "Test book",
    snapshot: snapshot(),
    syncState: { status: "saved" },
    settings: DEFAULT_READER_SETTINGS,
    engine: fakeEngine(),
    tocOpen: false,
    onTocOpenChange: vi.fn(),
    settingsOpen: false,
    onSettingsOpenChange: vi.fn(),
    resetConfirmOpen: false,
    onResetConfirmOpenChange: vi.fn(),
    onBack: vi.fn(),
    onPrev: vi.fn(),
    onNext: vi.fn(),
    onMarkFinished: vi.fn(),
    onMarkReading: vi.fn(),
    onResetProgress: vi.fn(),
    onSettingsChange: vi.fn(),
    isCurrentPositionBookmarked: false,
    isBookmarkPending: false,
    onToggleBookmark: vi.fn(),
    onOpenAnnotations: vi.fn(),
    ...overrides,
  }
  return { props, ...render(<ReaderShell {...props} />) }
}

describe("ReaderShell", () => {
  it("shows percent and calls navigation callbacks", () => {
    const { props } = renderShell()

    const progressbar = screen.getByRole("progressbar")
    expect(progressbar).toHaveAttribute("aria-valuenow", "43")
    expect(screen.getByText("43%")).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: READER_MESSAGES.nextPage }))
    fireEvent.click(screen.getByRole("button", { name: READER_MESSAGES.prevPage }))
    expect(props.onNext).toHaveBeenCalledTimes(1)
    expect(props.onPrev).toHaveBeenCalledTimes(1)
  })

  it("shows an indeterminate progressbar without aria-valuenow", () => {
    renderShell({ snapshot: snapshot({ percent: null }) })
    const progressbar = screen.getByRole("progressbar")
    expect(progressbar).not.toHaveAttribute("aria-valuenow")
    expect(screen.getByText("—")).toBeInTheDocument()
  })

  it("opens the TOC and navigates to the selected item", async () => {
    const onTocOpenChange = vi.fn()
    const { props } = renderShell({ tocOpen: true, onTocOpenChange })

    const item = await screen.findByRole("button", { name: "Chapter 1" })
    fireEvent.click(item)
    expect(props.engine?.goTo).toHaveBeenCalledWith(target)
    expect(onTocOpenChange).toHaveBeenCalledWith(false)

    const nested = screen.getByRole("button", { name: "Nested" })
    fireEvent.click(nested)
    expect(props.engine?.goTo).toHaveBeenCalledWith({
      type: "epub",
      href: "nested.xhtml",
    })
  })

  it("changes reader settings", async () => {
    const { props } = renderShell({ settingsOpen: true })

    const fontSize = screen.getByLabelText(/Font size/i)
    fireEvent.change(fontSize, { target: { value: "20" } })
    expect(props.onSettingsChange).toHaveBeenCalledWith({
      ...DEFAULT_READER_SETTINGS,
      fontSize: 20,
    })
  })

  it("requires confirmation before resetting progress", async () => {
    const onResetProgress = vi.fn()
    renderShell({ resetConfirmOpen: true, onResetProgress })

    expect(
      await screen.findByText(READER_MESSAGES.resetProgressConfirmTitle)
    ).toBeInTheDocument()
    expect(onResetProgress).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole("button", { name: READER_MESSAGES.confirm }))
    expect(onResetProgress).toHaveBeenCalledTimes(1)
  })

  it("renders bookmark and annotations buttons and handles callbacks", () => {
    const onToggleBookmark = vi.fn()
    const onOpenAnnotations = vi.fn()
    renderShell({ onToggleBookmark, onOpenAnnotations })

    const bookmarkButton = screen.getByRole("button", {
      name: READER_MESSAGES.addBookmark,
    })
    expect(bookmarkButton).toHaveAttribute("aria-pressed", "false")
    fireEvent.click(bookmarkButton)
    expect(onToggleBookmark).toHaveBeenCalledTimes(1)

    fireEvent.click(
      screen.getByRole("button", { name: READER_MESSAGES.annotations })
    )
    expect(onOpenAnnotations).toHaveBeenCalledTimes(1)
  })

  it("shows an active bookmark and disables it while pending or unready", () => {
    const { unmount } = renderShell({
      isCurrentPositionBookmarked: true,
      isBookmarkPending: false,
    })
    const active = screen.getByRole("button", {
      name: READER_MESSAGES.removeBookmark,
    })
    expect(active).toHaveAttribute("aria-pressed", "true")
    expect(active).not.toBeDisabled()
    unmount()

    renderShell({
      isCurrentPositionBookmarked: false,
      isBookmarkPending: true,
    })
    expect(
      screen.getByRole("button", { name: READER_MESSAGES.addBookmark })
    ).toBeDisabled()
  })

  it("disables the bookmark button when the reader is not ready", () => {
    renderShell({
      snapshot: snapshot({ phase: "restoring" }),
    })
    expect(
      screen.getByRole("button", { name: READER_MESSAGES.addBookmark })
    ).toBeDisabled()
  })

  it("disables the bookmark button when there is no location", () => {
    renderShell({
      snapshot: snapshot({ location: null }),
    })
    expect(
      screen.getByRole("button", { name: READER_MESSAGES.addBookmark })
    ).toBeDisabled()
  })

  it("renders error, unsupported and large-file screens", () => {
    const onRetry = vi.fn()
    const { rerender } = render(
      <ReaderError
        message="broken"
        onBack={vi.fn()}
        onRetry={onRetry}
        title={READER_MESSAGES.epubCorrupt}
      />
    )
    expect(screen.getByText(READER_MESSAGES.epubCorrupt)).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: READER_MESSAGES.retry }))
    expect(onRetry).toHaveBeenCalled()

    rerender(<ReaderUnsupported onBack={vi.fn()} />)
    expect(screen.getByText(READER_MESSAGES.unsupportedFormat)).toBeInTheDocument()

    const onOpen = vi.fn()
    rerender(
      <ReaderLargeFile
        onBack={vi.fn()}
        onOpen={onOpen}
        sizeBytes={60 * 1024 * 1024}
      />
    )
    expect(screen.getByText(/60 MB/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: READER_MESSAGES.openLargeFile }))
    expect(onOpen).toHaveBeenCalled()
  })
})
