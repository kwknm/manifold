import * as React from "react"
import { RiDeleteBinLine, RiPencilLine } from "@remixicon/react"

import { Button } from "@/components/ui/button"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import type { BookmarkDto, BookNoteDto } from "@/lib/api/types"
import {
  formatAnnotationPosition,
  sortAnnotationsInBookOrder,
} from "@/lib/reader/annotation-location"
import type { BookFormat } from "@/lib/reader/types"

export type ReaderAnnotationsPanelProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  format: BookFormat
  bookmarks: readonly BookmarkDto[]
  notes: readonly BookNoteDto[]
  isLoading: boolean
  isError: boolean
  onRetry: () => void
  canAddNoteHere: boolean
  onAddNoteHere: () => void
  onSelectBookmark: (bookmark: BookmarkDto) => void
  onSelectNote: (note: BookNoteDto) => void
  onEditNote: (note: BookNoteDto) => void
  onDeleteBookmark: (id: string) => void
  onDeleteNote: (id: string) => void
}

export function ReaderAnnotationsPanel({
  open,
  onOpenChange,
  format,
  bookmarks,
  notes,
  isLoading,
  isError,
  onRetry,
  canAddNoteHere,
  onAddNoteHere,
  onSelectBookmark,
  onSelectNote,
  onEditNote,
  onDeleteBookmark,
  onDeleteNote,
}: ReaderAnnotationsPanelProps) {
  const [confirmDeleteId, setConfirmDeleteId] = React.useState<string | null>(
    null
  )

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      setConfirmDeleteId(null)
    }
    onOpenChange(next)
  }

  const sortedBookmarks = sortAnnotationsInBookOrder(
    bookmarks,
    (bookmark) => bookmark.location,
    (bookmark) => bookmark.id,
    format
  )
  const sortedNotes = sortAnnotationsInBookOrder(
    notes,
    (note) => note.location,
    (note) => note.id,
    format
  )

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetContent side="right" className="overflow-y-auto">
        <SheetHeader>
          <SheetTitle>Bookmarks &amp; notes</SheetTitle>
          <SheetDescription>
            Saved positions, quotes and comments
          </SheetDescription>
        </SheetHeader>

        {isLoading ? (
          <p className="px-4 text-sm text-muted-foreground">Loading…</p>
        ) : isError ? (
          <div className="space-y-2 px-4">
            <p className="text-sm text-destructive" role="alert">
              Could not load bookmarks and notes.
            </p>
            <Button onClick={onRetry} size="sm" variant="outline">
              Retry
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-5 pb-6">
            <section aria-label="Bookmarks" className="space-y-2">
              <h3 className="px-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                Bookmarks
              </h3>
              {sortedBookmarks.length === 0 ? (
                <p className="px-2 text-sm text-muted-foreground">
                  No bookmarks yet.
                </p>
              ) : (
                <ul className="flex flex-col gap-1 px-2">
                  {sortedBookmarks.map((bookmark, index) => (
                    <li key={bookmark.id}>
                      {confirmDeleteId === bookmark.id ? (
                        <div className="flex flex-wrap items-center gap-2 rounded-md border px-2 py-1.5">
                          <span className="flex-1 text-sm">
                            Delete bookmark?
                          </span>
                          <Button
                            onClick={() => {
                              setConfirmDeleteId(null)
                              onDeleteBookmark(bookmark.id)
                            }}
                            size="sm"
                          >
                            Confirm
                          </Button>
                          <Button
                            onClick={() => setConfirmDeleteId(null)}
                            size="sm"
                            variant="outline"
                          >
                            Cancel
                          </Button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1">
                          <button
                            className="flex-1 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted"
                            onClick={() => onSelectBookmark(bookmark)}
                            type="button"
                          >
                            <div className="font-medium">
                              Bookmark {index + 1}
                            </div>
                            <div className="text-xs text-muted-foreground">
                              {formatAnnotationPosition(
                                bookmark.location,
                                format
                              )}
                            </div>
                          </button>
                          <Button
                            aria-label="Delete bookmark"
                            onClick={() => setConfirmDeleteId(bookmark.id)}
                            size="icon-sm"
                            variant="ghost"
                          >
                            <RiDeleteBinLine />
                          </Button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section aria-label="Notes" className="space-y-2">
              <h3 className="px-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                Notes
              </h3>
              <div className="px-2">
                <Button
                  disabled={!canAddNoteHere}
                  onClick={onAddNoteHere}
                  size="sm"
                  variant="outline"
                >
                  Add note here
                </Button>
              </div>
              {sortedNotes.length === 0 ? (
                <p className="px-2 text-sm text-muted-foreground">
                  No notes yet.
                </p>
              ) : (
                <ul className="flex flex-col gap-1 px-2">
                  {sortedNotes.map((note) => (
                    <li key={note.id}>
                      {confirmDeleteId === note.id ? (
                        <div className="flex flex-wrap items-center gap-2 rounded-md border px-2 py-1.5">
                          <span className="flex-1 text-sm">
                            Delete note?
                          </span>
                          <Button
                            onClick={() => {
                              setConfirmDeleteId(null)
                              onDeleteNote(note.id)
                            }}
                            size="sm"
                          >
                            Confirm
                          </Button>
                          <Button
                            onClick={() => setConfirmDeleteId(null)}
                            size="sm"
                            variant="outline"
                          >
                            Cancel
                          </Button>
                        </div>
                      ) : (
                        <div className="flex items-start gap-1">
                          <button
                            className="flex-1 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted"
                            onClick={() => onSelectNote(note)}
                            type="button"
                          >
                            {note.quote !== null ? (
                              <blockquote className="line-clamp-4 text-sm italic">
                                {note.quote}
                              </blockquote>
                            ) : null}
                            {note.comment !== null ? (
                              <p className="mt-1 text-sm whitespace-pre-wrap">
                                {note.comment}
                              </p>
                            ) : null}
                            <div className="mt-1 text-xs text-muted-foreground">
                              {formatAnnotationPosition(note.location, format)}
                            </div>
                          </button>
                          <div className="flex items-center">
                            <Button
                              aria-label="Edit note"
                              onClick={() => onEditNote(note)}
                              size="icon-sm"
                              variant="ghost"
                            >
                              <RiPencilLine />
                            </Button>
                            <Button
                              aria-label="Delete note"
                              onClick={() => setConfirmDeleteId(note.id)}
                              size="icon-sm"
                              variant="ghost"
                            >
                              <RiDeleteBinLine />
                            </Button>
                          </div>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </SheetContent>
    </Sheet>
  )
}
