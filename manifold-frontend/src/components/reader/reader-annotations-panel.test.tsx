import * as React from "react"
import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { ReaderAnnotationsPanel } from "@/components/reader/reader-annotations-panel"
import type { BookmarkDto, BookNoteDto } from "@/lib/api/types"

const bookmarks: BookmarkDto[] = [
  {
    id: "bookmark-1",
    bookId: "book-1",
    locationType: "pdf",
    locationVersion: 1,
    location: JSON.stringify({ type: "pdf", page: 1 }),
    createdAt: "2026-01-01T00:00:00Z",
  },
]

const notes: BookNoteDto[] = [
  {
    id: "note-1",
    bookId: "book-1",
    locationType: "pdf",
    locationVersion: 1,
    location: JSON.stringify({
      type: "pdf",
      page: 2,
      start: 0,
      end: 4,
    }),
    quote: "Quote text",
    comment: "Comment text",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  },
]

function renderPanel(
  overrides: Partial<React.ComponentProps<typeof ReaderAnnotationsPanel>> = {}
) {
  const props: React.ComponentProps<typeof ReaderAnnotationsPanel> = {
    open: true,
    onOpenChange: vi.fn(),
    format: "pdf",
    bookmarks,
    notes,
    isLoading: false,
    isError: false,
    onRetry: vi.fn(),
    canAddNoteHere: true,
    onAddNoteHere: vi.fn(),
    onSelectBookmark: vi.fn(),
    onSelectNote: vi.fn(),
    onEditNote: vi.fn(),
    onDeleteBookmark: vi.fn(),
    onDeleteNote: vi.fn(),
    ...overrides,
  }
  return { props, ...render(<ReaderAnnotationsPanel {...props} />) }
}

describe("ReaderAnnotationsPanel", () => {
  it("renders bookmarks and notes in sections", () => {
    renderPanel()

    const bookmarksRegion = screen.getByRole("region", { name: "Bookmarks" })
    expect(bookmarksRegion).toHaveTextContent("Bookmark 1")
    expect(bookmarksRegion).toHaveTextContent("Page 1")

    const notesRegion = screen.getByRole("region", { name: "Notes" })
    expect(notesRegion).toHaveTextContent("Quote text")
    expect(notesRegion).toHaveTextContent("Comment text")
    expect(notesRegion).toHaveTextContent("Page 2")
    expect(
      screen.getByRole("heading", { name: "Bookmarks" })
    ).toBeInTheDocument()
  })

  it("selects and edits annotations", () => {
    const onSelectBookmark = vi.fn()
    const onSelectNote = vi.fn()
    const onEditNote = vi.fn()
    renderPanel({ onSelectBookmark, onSelectNote, onEditNote })

    fireEvent.click(screen.getByRole("button", { name: /Bookmark 1/ }))
    expect(onSelectBookmark).toHaveBeenCalledWith(bookmarks[0])

    const notesRegion = screen.getByRole("region", { name: "Notes" })
    fireEvent.click(
      notesRegion.querySelector("li button") as HTMLButtonElement
    )
    expect(onSelectNote).toHaveBeenCalledWith(notes[0])

    fireEvent.click(screen.getByRole("button", { name: "Edit note" }))
    expect(onEditNote).toHaveBeenCalledWith(notes[0])
  })

  it("confirms inline before deleting a bookmark", () => {
    const onDeleteBookmark = vi.fn()
    const onSelectBookmark = vi.fn()
    renderPanel({ onDeleteBookmark, onSelectBookmark })

    fireEvent.click(
      screen.getByRole("button", { name: "Delete bookmark" })
    )
    expect(onDeleteBookmark).not.toHaveBeenCalled()
    expect(onSelectBookmark).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }))
    expect(
      screen.getByRole("button", { name: "Delete bookmark" })
    ).toBeInTheDocument()

    fireEvent.click(
      screen.getByRole("button", { name: "Delete bookmark" })
    )
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }))
    expect(onDeleteBookmark).toHaveBeenCalledWith("bookmark-1")
  })

  it("shows empty states and error retry", () => {
    const onRetry = vi.fn()
    const { rerender } = renderPanel({
      bookmarks: [],
      notes: [],
    })
    expect(screen.getByText("No bookmarks yet.")).toBeInTheDocument()
    expect(screen.getByText("No notes yet.")).toBeInTheDocument()

    rerender(
      <ReaderAnnotationsPanel
        bookmarks={[]}
        canAddNoteHere={false}
        format="pdf"
        isError
        isLoading={false}
        notes={[]}
        onAddNoteHere={vi.fn()}
        onDeleteBookmark={vi.fn()}
        onDeleteNote={vi.fn()}
        onEditNote={vi.fn()}
        onOpenChange={vi.fn()}
        onRetry={onRetry}
        onSelectBookmark={vi.fn()}
        onSelectNote={vi.fn()}
        open
      />
    )
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Could not load bookmarks and notes."
    )
    fireEvent.click(screen.getByRole("button", { name: "Retry" }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })
})
