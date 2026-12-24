import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import {
  ReaderNoteEditorDialog,
  type NoteEditorState,
} from "@/components/reader/reader-note-editor-dialog"
import type { BookNoteDto } from "@/lib/api/types"

const note: BookNoteDto = {
  id: "note-1",
  bookId: "book-1",
  locationType: "epub",
  locationVersion: 1,
  location: JSON.stringify({ type: "epub", cfi: "epubcfi(/6/2!/4/2)" }),
  quote: "Existing quote",
  comment: "Existing comment",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
}

const createState: NoteEditorState = {
  mode: "create",
  locationType: "epub",
  locationJson: JSON.stringify({ type: "epub", cfi: "epubcfi(/6/2!/4/2)" }),
  initialQuote: "Initial quote",
  focusComment: true,
}

describe("ReaderNoteEditorDialog", () => {
  it("fills the initial quote and validates an empty submit", () => {
    const onSave = vi.fn(async () => undefined)
    render(
      <ReaderNoteEditorDialog
        onClose={vi.fn()}
        onSave={onSave}
        state={createState}
      />
    )

    expect(screen.getByLabelText("Quote")).toHaveValue("Initial quote")
    fireEvent.change(screen.getByLabelText("Quote"), {
      target: { value: "" },
    })
    fireEvent.click(screen.getByRole("button", { name: "Save" }))

    expect(screen.getByRole("alert")).toHaveTextContent(
      /Enter a quote, a comment, or both/
    )
    expect(onSave).not.toHaveBeenCalled()
  })

  it("trims values and passes null for empty fields", async () => {
    const onSave = vi.fn(async () => undefined)
    render(
      <ReaderNoteEditorDialog
        onClose={vi.fn()}
        onSave={onSave}
        state={createState}
      />
    )

    fireEvent.change(screen.getByLabelText("Quote"), {
      target: { value: "  Trimmed quote  " },
    })
    fireEvent.change(screen.getByLabelText("Comment"), {
      target: { value: "   " },
    })
    fireEvent.click(screen.getByRole("button", { name: "Save" }))

    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({
        quote: "Trimmed quote",
        comment: null,
      })
    )
  })

  it("keeps the dialog and input when saving fails", async () => {
    const onSave = vi.fn(async () => {
      throw new Error("Could not save the note.")
    })
    render(
      <ReaderNoteEditorDialog
        onClose={vi.fn()}
        onSave={onSave}
        state={createState}
      />
    )

    fireEvent.change(screen.getByLabelText("Comment"), {
      target: { value: "keep me" },
    })
    fireEvent.click(screen.getByRole("button", { name: "Save" }))

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not save the note."
    )
    expect(screen.getByLabelText("Comment")).toHaveValue("keep me")
    expect(screen.getByRole("heading", { name: "Add note" })).toBeInTheDocument()
  })

  it("saves and deletes in edit mode after confirmation", async () => {
    const onSave = vi.fn(async () => undefined)
    const onDelete = vi.fn(async () => undefined)
    render(
      <ReaderNoteEditorDialog
        onClose={vi.fn()}
        onDelete={onDelete}
        onSave={onSave}
        state={{ mode: "edit", note }}
      />
    )

    expect(screen.getByLabelText("Quote")).toHaveValue("Existing quote")
    fireEvent.click(screen.getByRole("button", { name: "Save" }))
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({
        quote: "Existing quote",
        comment: "Existing comment",
      })
    )

    fireEvent.click(screen.getByRole("button", { name: "Delete" }))
    expect(onDelete).not.toHaveBeenCalled()
    expect(screen.getByText("Delete note?")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }))
    await waitFor(() => expect(onDelete).toHaveBeenCalledTimes(1))
  })
})
