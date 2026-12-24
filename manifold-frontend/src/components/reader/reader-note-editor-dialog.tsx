import * as React from "react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import type { BookNoteDto, ReadingLocationType } from "@/lib/api/types"
import { ANNOTATION_TEXT_MAX_LENGTH } from "@/lib/reader/annotation-location"

export type NoteEditorState =
  | {
      mode: "create"
      locationType: ReadingLocationType
      locationJson: string
      initialQuote: string | null
      focusComment: boolean
    }
  | { mode: "edit"; note: BookNoteDto }

export type NoteEditorSaveValues = {
  quote: string | null
  comment: string | null
}

export type ReaderNoteEditorDialogProps = {
  state: NoteEditorState
  onClose: () => void
  onSave: (values: NoteEditorSaveValues) => Promise<void>
  onDelete?: () => Promise<void>
}

export function ReaderNoteEditorDialog({
  state,
  onClose,
  onSave,
  onDelete,
}: ReaderNoteEditorDialogProps) {
  const [quote, setQuote] = React.useState(
    state.mode === "create"
      ? (state.initialQuote ?? "")
      : (state.note.quote ?? "")
  )
  const [comment, setComment] = React.useState(
    state.mode === "create" ? "" : (state.note.comment ?? "")
  )
  const [error, setError] = React.useState<string | null>(null)
  const [isSaving, setIsSaving] = React.useState(false)
  const [isDeleting, setIsDeleting] = React.useState(false)
  const [confirmDelete, setConfirmDelete] = React.useState(false)

  const handleSubmit = async () => {
    if (
      quote.length > ANNOTATION_TEXT_MAX_LENGTH ||
      comment.length > ANNOTATION_TEXT_MAX_LENGTH
    ) {
      setError("Quote and comment must be at most 4000 characters each.")
      return
    }

    const cleanQuote = quote.trim()
    const cleanComment = comment.trim()
    if (!cleanQuote && !cleanComment) {
      setError("Enter a quote, a comment, or both.")
      return
    }

    setError(null)
    setIsSaving(true)
    try {
      await onSave({
        quote: cleanQuote || null,
        comment: cleanComment || null,
      })
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : "Could not save the note."
      )
    } finally {
      setIsSaving(false)
    }
  }

  const handleConfirmDelete = async () => {
    setError(null)
    setIsDeleting(true)
    try {
      await onDelete?.()
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : "Could not delete the note."
      )
      setConfirmDelete(false)
    } finally {
      setIsDeleting(false)
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !isSaving && !isDeleting) {
          onClose()
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {state.mode === "create" ? "Add note" : "Edit note"}
          </DialogTitle>
        </DialogHeader>

        <form
          className="space-y-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            void handleSubmit()
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="note-quote">Quote</Label>
            <Textarea
              id="note-quote"
              maxLength={ANNOTATION_TEXT_MAX_LENGTH}
              onChange={(event) => setQuote(event.target.value)}
              rows={4}
              value={quote}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="note-comment">Comment</Label>
            <Textarea
              autoFocus={
                state.mode === "edit" ||
                (state.mode === "create" && state.focusComment)
              }
              id="note-comment"
              maxLength={ANNOTATION_TEXT_MAX_LENGTH}
              onChange={(event) => setComment(event.target.value)}
              rows={4}
              value={comment}
            />
          </div>

          {error !== null ? (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
            {state.mode === "edit" ? (
              confirmDelete ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm">Delete note?</span>
                  <Button
                    disabled={isDeleting || isSaving}
                    onClick={() => void handleConfirmDelete()}
                    type="button"
                  >
                    Confirm
                  </Button>
                  <Button
                    disabled={isDeleting || isSaving}
                    onClick={() => setConfirmDelete(false)}
                    type="button"
                    variant="outline"
                  >
                    Cancel
                  </Button>
                </div>
              ) : (
                <Button
                  disabled={isSaving || isDeleting}
                  onClick={() => setConfirmDelete(true)}
                  type="button"
                  variant="destructive"
                >
                  Delete
                </Button>
              )
            ) : null}
            <Button
              disabled={isSaving || isDeleting}
              onClick={onClose}
              type="button"
              variant="outline"
            >
              Cancel
            </Button>
            <Button disabled={isSaving || isDeleting} type="submit">
              Save
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
