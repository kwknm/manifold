import * as React from "react"
import { useNavigate, useParams } from "react-router-dom"
import { useQuery } from "@tanstack/react-query"
import { toast } from "sonner"

import { useAuth } from "@/components/auth-provider"
import { ReaderAnnotationsPanel } from "@/components/reader/reader-annotations-panel"
import {
  ReaderError,
  ReaderLargeFile,
  ReaderLoading,
  ReaderUnsupported,
} from "@/components/reader/reader-error"
import {
  ReaderNoteEditorDialog,
  type NoteEditorSaveValues,
  type NoteEditorState,
} from "@/components/reader/reader-note-editor-dialog"
import { ReaderSelectionPopover } from "@/components/reader/reader-selection-popover"
import { ReaderShell } from "@/components/reader/reader-shell"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { useBook } from "@/hooks/use-library"
import { useReader } from "@/hooks/use-reader"
import { useReaderAnnotations } from "@/hooks/use-reader-annotations"
import { useReaderProgress } from "@/hooks/use-reader-progress"
import { useReaderShortcuts } from "@/hooks/use-reader-shortcuts"
import { getBookFile, getReadingProgress } from "@/lib/api/books"
import { isApiError } from "@/lib/api/client"
import type {
  BookFile,
  BookNoteDto,
  ReadingLocationType,
} from "@/lib/api/types"
import { detectBookFormat } from "@/lib/book-format"
import { ANNOTATION_TEXT_MAX_LENGTH } from "@/lib/reader/annotation-location"
import { isReaderFormatSupported } from "@/lib/reader/config"
import { serializeLocation } from "@/lib/reader/location-codec"
import { READER_MESSAGES } from "@/lib/reader/messages"
import type { ServerProgressResult } from "@/lib/reader/progress-sync"
import {
  loadSettings,
  saveSettings,
} from "@/lib/reader/settings-storage"
import type {
  ReaderEngine,
  ReaderSettings,
  ReaderTextSelection,
} from "@/lib/reader/types"

export function ReaderLoadingFallback() {
  return <ReaderLoading label="Loading reader…" />
}

export function ReaderPage() {
  const { bookId = "" } = useParams()

  if (!bookId) {
    return (
      <ReaderError
        message={READER_MESSAGES.bookNotFound}
        onBack={() => {
          window.location.assign("/")
        }}
        title={READER_MESSAGES.bookNotFound}
      />
    )
  }

  return <ReaderQueries bookId={bookId} key={bookId} />
}

function ReaderQueries({ bookId }: { bookId: string }) {
  const navigate = useNavigate()
  const { user } = useAuth()
  const userId = user?.id ?? ""

  const bookQuery = useBook(bookId)

  const fileQuery = useQuery({
    queryKey: ["book-file", bookId],
    queryFn: ({ signal }) => getBookFile(bookId, signal),
    enabled: bookQuery.isSuccess,
  })

  const progressQuery = useQuery({
    queryKey: ["reading-progress", bookId],
    queryFn: ({ signal }) => getReadingProgress(bookId, signal),
    enabled: bookQuery.isSuccess,
  })

  const progressResult = React.useMemo<ServerProgressResult | undefined>(() => {
    if (progressQuery.isSuccess) {
      return { kind: "ok", dto: progressQuery.data }
    }

    if (progressQuery.isError) {
      if (isApiError(progressQuery.error) && progressQuery.error.status === 401) {
        return undefined
      }
      return { kind: "unavailable" }
    }

    return undefined
  }, [
    progressQuery.isSuccess,
    progressQuery.data,
    progressQuery.isError,
    progressQuery.error,
  ])

  const goBackToBook = React.useCallback(() => {
    navigate(`/books/${bookId}`)
  }, [bookId, navigate])

  if (bookQuery.isPending) {
    return <ReaderLoading label="Loading book…" />
  }

  if (bookQuery.isError) {
    const isMissing =
      isApiError(bookQuery.error) && bookQuery.error.status === 404
    const message =
      bookQuery.error instanceof Error
        ? bookQuery.error.message
        : READER_MESSAGES.bookNotFound

    return (
      <ReaderError
        message={isMissing ? READER_MESSAGES.bookNotFound : message}
        onBack={goBackToBook}
        onRetry={isMissing ? undefined : () => void bookQuery.refetch()}
        title={
          isMissing ? READER_MESSAGES.bookNotFound : "Could not load the book"
        }
      />
    )
  }

  if (fileQuery.isError) {
    const missing =
      isApiError(fileQuery.error) && fileQuery.error.status === 404
    return (
      <ReaderError
        message={
          missing
            ? READER_MESSAGES.fileUnavailable
            : fileQuery.error instanceof Error
              ? fileQuery.error.message
              : READER_MESSAGES.networkOrCors
        }
        onBack={goBackToBook}
        onRetry={() => void fileQuery.refetch()}
        title="Could not prepare the book file"
      />
    )
  }

  if (fileQuery.isPending || progressResult === undefined || !fileQuery.data) {
    return <ReaderLoading label="Preparing the book…" />
  }

  const detectedFormat = detectBookFormat(
    fileQuery.data.fileName,
    fileQuery.data.contentType
  )

  if (!detectedFormat || !isReaderFormatSupported(detectedFormat)) {
    return <ReaderUnsupported onBack={goBackToBook} />
  }

  return (
    <ReaderSession
      bookId={bookId}
      bookTitle={bookQuery.data.title}
      file={fileQuery.data}
      initialProgress={progressResult}
      key={`${bookId}:${userId}`}
      onBack={goBackToBook}
      userId={userId}
    />
  )
}

function ReaderSession({
  bookId,
  userId,
  bookTitle,
  file,
  initialProgress,
  onBack,
}: {
  bookId: string
  userId: string
  bookTitle: string
  file: BookFile
  initialProgress: ServerProgressResult
  onBack: () => void
}) {
  const [stableProgress] = React.useState<ServerProgressResult>(
    () => initialProgress
  )
  const [settings, setSettings] = React.useState<ReaderSettings>(() =>
    loadSettings()
  )
  const [tocOpen, setTocOpen] = React.useState(false)
  const [settingsOpen, setSettingsOpen] = React.useState(false)
  const [resetConfirmOpen, setResetConfirmOpen] = React.useState(false)
  const [noteText, setNoteText] = React.useState<string | null>(null)
  const [annotationsOpen, setAnnotationsOpen] = React.useState(false)
  const [selectionPopover, setSelectionPopover] =
    React.useState<ReaderTextSelection | null>(null)
  const [editorSession, setEditorSession] = React.useState<{
    key: number
    value: NoteEditorState
  } | null>(null)
  const editorSessionKeyRef = React.useRef(0)
  const hostRef = React.useRef<HTMLDivElement | null>(null)
  const engineRef = React.useRef<ReaderEngine | null>(null)

  const annotations = useReaderAnnotations(bookId, true)

  const handleSettingsChange = React.useCallback((next: ReaderSettings) => {
    setSettings(next)
    saveSettings(next)
  }, [])

  const clearVisibleSelection = React.useCallback(() => {
    engineRef.current?.clearSelection()
  }, [])

  const dismissSelectionPopover = React.useCallback(() => {
    clearVisibleSelection()
    setSelectionPopover(null)
  }, [clearVisibleSelection])

  const handleEscape = React.useCallback(() => {
    engineRef.current?.clearSelection()
    setTocOpen(false)
    setSettingsOpen(false)
    setResetConfirmOpen(false)
    setNoteText(null)
    setAnnotationsOpen(false)
    setSelectionPopover(null)
    setEditorSession(null)
  }, [])

  const handleContentPointerDown = React.useCallback(() => {
    setSelectionPopover(null)
  }, [])

  const handleTextSelected = React.useCallback(
    (selection: ReaderTextSelection) => {
      if (selection.quote.length > ANNOTATION_TEXT_MAX_LENGTH) {
        toast.error(READER_MESSAGES.selectionTooLong)
        return
      }
      setAnnotationsOpen(false)
      setSelectionPopover(selection)
    },
    []
  )

  const handleSelectionError = React.useCallback((message: string) => {
    setSelectionPopover(null)
    toast.error(message)
  }, [])

  const openCreateNoteEditor = React.useCallback(
    (
      locationType: ReadingLocationType,
      locationJson: string,
      initialQuote: string | null
    ) => {
      setAnnotationsOpen(false)
      setSelectionPopover(null)
      setEditorSession({
        key: ++editorSessionKeyRef.current,
        value: {
          mode: "create",
          locationType,
          locationJson,
          initialQuote,
          focusComment: true,
        },
      })
    },
    []
  )

  const openEditNote = React.useCallback((note: BookNoteDto) => {
    setAnnotationsOpen(false)
    setSelectionPopover(null)
    setEditorSession({
      key: ++editorSessionKeyRef.current,
      value: { mode: "edit", note },
    })
  }, [])

  const handleHighlightClick = React.useCallback(
    (noteId: string) => {
      const note = annotations.notes.find((item) => item.id === noteId)
      if (note) {
        openEditNote(note)
      }
    },
    [annotations.notes, openEditNote]
  )

  const overlaysOpen =
    tocOpen ||
    settingsOpen ||
    resetConfirmOpen ||
    noteText !== null ||
    annotationsOpen ||
    editorSession !== null ||
    selectionPopover !== null

  const reader = useReader({
    bookId,
    userId,
    hostRef,
    file,
    progressResult: stableProgress,
    settings,
    fallbackTitle: bookTitle,
    onEscape: handleEscape,
    onOpenNote: setNoteText,
    onContentPointerDown: handleContentPointerDown,
    navigationBlocked: overlaysOpen,
    onTextSelected: handleTextSelected,
    onHighlightClick: handleHighlightClick,
    onSelectionError: handleSelectionError,
  })

  React.useEffect(() => {
    engineRef.current = reader.engine
  }, [reader.engine])

  const progress = useReaderProgress({
    bookId,
    userId,
    format: reader.format,
    resolved: reader.resolved,
    snapshot: reader.snapshot,
  })

  const shortcutsEnabled = reader.loadPhase === "ready" && !overlaysOpen

  useReaderShortcuts(reader.engine, shortcutsEnabled)

  const highlightItems = React.useMemo(
    () =>
      annotations.notes.map((note) => ({
        id: note.id,
        locationJson: note.location,
        quote: note.quote,
      })),
    [annotations.notes]
  )

  React.useEffect(() => {
    reader.engine?.setHighlights(highlightItems)
  }, [reader.engine, highlightItems, reader.snapshot.phase])

  const conflictShownRef = React.useRef(false)
  React.useEffect(() => {
    if (reader.resolved?.conflict && !conflictShownRef.current) {
      conflictShownRef.current = true
      toast.info(READER_MESSAGES.conflictSynced)
    }
  }, [reader.resolved])

  if (reader.loadPhase === "large" && reader.largeFileBytes !== null) {
    return (
      <ReaderLargeFile
        onBack={onBack}
        onOpen={reader.acceptLargeFile}
        sizeBytes={reader.largeFileBytes}
      />
    )
  }

  if (reader.loadPhase === "error") {
    return (
      <ReaderError
        message={reader.loadError ?? READER_MESSAGES.networkOrCors}
        onBack={onBack}
        onRetry={reader.retry}
        title="Could not load the book file"
      />
    )
  }

  if (reader.loadPhase === "ready" && reader.snapshot.phase === "error") {
    return (
      <ReaderError
        message="The book could not be opened."
        onBack={onBack}
        onRetry={reader.retry}
        title={reader.snapshot.error ?? READER_MESSAGES.epubCorrupt}
      />
    )
  }

  const canShowShell =
    reader.loadPhase === "ready" &&
    reader.loadedFile !== null &&
    reader.resolved !== null

  if (!canShowShell) {
    const downloaded = reader.loadProgress?.loadedBytes ?? null
    const expected = reader.loadProgress?.expectedBytes ?? null
    const toMb = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    const detail =
      downloaded !== null
        ? expected !== null && expected > 0
          ? `${toMb(downloaded)} of ${toMb(expected)}`
          : toMb(downloaded)
        : undefined

    return (
      <ReaderLoading
        detail={detail}
        label={
          reader.loadPhase === "loading"
            ? "Downloading book…"
            : reader.loadPhase === "idle"
              ? "Opening book…"
              : "Loading book…"
        }
      />
    )
  }

  const currentLocation = reader.snapshot.location
  let currentLocationJson: string | null = null
  try {
    currentLocationJson = currentLocation
      ? serializeLocation(currentLocation)
      : null
  } catch {
    currentLocationJson = null
  }
  const existingBookmark =
    currentLocationJson !== null && currentLocation !== null
      ? annotations.bookmarks.find(
          (bookmark) =>
            bookmark.location === currentLocationJson &&
            bookmark.locationType === currentLocation.type
        )
      : undefined
  const isCurrentPositionBookmarked = existingBookmark !== undefined

  const handleToggleBookmark = async () => {
    if (
      !currentLocation ||
      currentLocationJson === null ||
      annotations.isBookmarkPending
    ) {
      return
    }

    try {
      if (existingBookmark) {
        await annotations.removeBookmark(existingBookmark.id)
      } else {
        await annotations.addBookmark({
          locationType: currentLocation.type,
          locationVersion: 1,
          location: currentLocationJson,
        })
      }
    } catch {
      toast.error(
        existingBookmark
          ? READER_MESSAGES.bookmarkRemoveError
          : READER_MESSAGES.bookmarkSaveError
      )
    }
  }

  const handleHighlightSelection = async () => {
    const selection = selectionPopover
    if (!selection) {
      return
    }

    try {
      await annotations.addNote({
        locationType: selection.locationType,
        locationVersion: 1,
        location: selection.locationJson,
        quote: selection.quote,
        comment: null,
      })
      clearVisibleSelection()
      setSelectionPopover((current) =>
        current === selection ? null : current
      )
    } catch {
      toast.error(READER_MESSAGES.noteSaveError)
    }
  }

  const handleSaveEditor = async (
    state: NoteEditorState,
    values: NoteEditorSaveValues
  ) => {
    if (state.mode === "create") {
      await annotations.addNote({
        locationType: state.locationType,
        locationVersion: 1,
        location: state.locationJson,
        quote: values.quote,
        comment: values.comment,
      })
    } else {
      await annotations.updateNote(state.note.id, {
        quote: values.quote,
        comment: values.comment,
      })
    }
    clearVisibleSelection()
    setEditorSession(null)
  }

  const handleDeleteNoteById = async (noteId: string) => {
    await annotations.deleteNote(noteId)
    clearVisibleSelection()
    setEditorSession(null)
  }

  const handleAddNoteHere = () => {
    const location = reader.snapshot.location
    if (!location) {
      return
    }
    try {
      const locationJson = serializeLocation(location)
      openCreateNoteEditor(location.type, locationJson, null)
    } catch {
      toast.error(READER_MESSAGES.locationTooLong)
    }
  }

  const handleSelectBookmark = async (location: string) => {
    clearVisibleSelection()
    setAnnotationsOpen(false)
    setSelectionPopover(null)
    try {
      await reader.engine?.reveal(location, false)
    } catch {
      toast.error(READER_MESSAGES.jumpBookmarkError)
    }
  }

  const handleSelectNote = async (location: string) => {
    clearVisibleSelection()
    setAnnotationsOpen(false)
    setSelectionPopover(null)
    try {
      await reader.engine?.reveal(location, true)
    } catch {
      toast.error(READER_MESSAGES.jumpNoteError)
    }
  }

  const handleDeleteBookmark = async (id: string) => {
    try {
      await annotations.removeBookmark(id)
    } catch {
      toast.error(READER_MESSAGES.bookmarkRemoveError)
    }
  }

  const handleDeleteNote = async (id: string) => {
    try {
      await annotations.deleteNote(id)
    } catch {
      toast.error(READER_MESSAGES.noteDeleteError)
    }
  }

  const currentEditorState = editorSession?.value ?? null

  return (
    <>
      <ReaderShell
        engine={reader.engine}
        isBookmarkPending={annotations.isBookmarkPending}
        isCurrentPositionBookmarked={isCurrentPositionBookmarked}
        onBack={onBack}
        onMarkFinished={() => {
          dismissSelectionPopover()
          progress.markFinished()
        }}
        onMarkReading={() => {
          dismissSelectionPopover()
          progress.markReading()
        }}
        onNext={() => {
          dismissSelectionPopover()
          void reader.engine?.next()
        }}
        onOpenAnnotations={() => {
          dismissSelectionPopover()
          setAnnotationsOpen(true)
        }}
        onPrev={() => {
          dismissSelectionPopover()
          void reader.engine?.prev()
        }}
        onResetConfirmOpenChange={(open) => {
          if (open) {
            dismissSelectionPopover()
          }
          setResetConfirmOpen(open)
        }}
        onResetProgress={() => {
          dismissSelectionPopover()
          void progress.resetProgress()
        }}
        onSettingsChange={handleSettingsChange}
        onSettingsOpenChange={(open) => {
          if (open) {
            dismissSelectionPopover()
          }
          setSettingsOpen(open)
        }}
        onToggleBookmark={() => {
          void handleToggleBookmark()
        }}
        onTocOpenChange={(open) => {
          if (open) {
            dismissSelectionPopover()
          }
          setTocOpen(open)
        }}
        overlay={
          reader.snapshot.phase !== "ready" ? (
            <div className="flex items-center gap-2 text-sm">
              <div className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
              Opening book…
            </div>
          ) : null
        }
        resetConfirmOpen={resetConfirmOpen}
        settings={settings}
        settingsOpen={settingsOpen}
        snapshot={reader.snapshot}
        syncState={progress.syncState}
        title={bookTitle}
        tocOpen={tocOpen}
      >
        <div className="h-full w-full overflow-hidden" ref={hostRef} />
      </ReaderShell>

      {reader.format !== null ? (
        <ReaderAnnotationsPanel
          bookmarks={annotations.bookmarks}
          canAddNoteHere={
            reader.snapshot.phase === "ready" &&
            reader.snapshot.location !== null
          }
          format={reader.format}
          isError={annotations.isError}
          isLoading={annotations.isLoading}
          notes={annotations.notes}
          onAddNoteHere={handleAddNoteHere}
          onDeleteBookmark={(id) => {
            void handleDeleteBookmark(id)
          }}
          onDeleteNote={(id) => {
            void handleDeleteNote(id)
          }}
          onEditNote={(note) => openEditNote(note)}
          onOpenChange={(open) => setAnnotationsOpen(open)}
          onRetry={annotations.retry}
          onSelectBookmark={(bookmark) => {
            void handleSelectBookmark(bookmark.location)
          }}
          onSelectNote={(note) => {
            void handleSelectNote(note.location)
          }}
          open={annotationsOpen}
        />
      ) : null}

      {selectionPopover !== null ? (
        <ReaderSelectionPopover
          isPending={annotations.isNoteSaving}
          onAddNote={() => {
            if (!selectionPopover) {
              return
            }
            openCreateNoteEditor(
              selectionPopover.locationType,
              selectionPopover.locationJson,
              selectionPopover.quote
            )
          }}
          onClose={dismissSelectionPopover}
          onHighlight={() => {
            void handleHighlightSelection()
          }}
          selection={selectionPopover}
        />
      ) : null}

      {currentEditorState !== null && editorSession !== null ? (
        <ReaderNoteEditorDialog
          key={editorSession.key}
          onClose={() => {
            clearVisibleSelection()
            setEditorSession(null)
          }}
          onDelete={
            currentEditorState.mode === "edit"
              ? () =>
                  handleDeleteNoteById(currentEditorState.note.id)
              : undefined
          }
          onSave={(values) => handleSaveEditor(currentEditorState, values)}
          state={currentEditorState}
        />
      ) : null}

      <Dialog
        open={noteText !== null}
        onOpenChange={(open) => {
          if (!open) {
            setNoteText(null)
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Note</DialogTitle>
          </DialogHeader>
          <p className="max-h-[50vh] overflow-y-auto text-sm whitespace-pre-wrap">
            {noteText}
          </p>
        </DialogContent>
      </Dialog>
    </>
  )
}
