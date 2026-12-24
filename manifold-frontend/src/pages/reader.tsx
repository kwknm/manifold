import * as React from "react"
import { useNavigate, useParams } from "react-router-dom"
import { useQuery } from "@tanstack/react-query"
import { toast } from "sonner"

import { useAuth } from "@/components/auth-provider"
import {
  ReaderError,
  ReaderLargeFile,
  ReaderLoading,
  ReaderUnsupported,
} from "@/components/reader/reader-error"
import { ReaderShell } from "@/components/reader/reader-shell"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { useBook } from "@/hooks/use-library"
import { useReader } from "@/hooks/use-reader"
import { useReaderProgress } from "@/hooks/use-reader-progress"
import { useReaderShortcuts } from "@/hooks/use-reader-shortcuts"
import { getBookFile, getReadingProgress } from "@/lib/api/books"
import { isApiError } from "@/lib/api/client"
import type { BookFile } from "@/lib/api/types"
import { detectBookFormat } from "@/lib/book-format"
import { isReaderFormatSupported } from "@/lib/reader/config"
import { READER_MESSAGES } from "@/lib/reader/messages"
import type { ServerProgressResult } from "@/lib/reader/progress-sync"
import {
  loadSettings,
  saveSettings,
} from "@/lib/reader/settings-storage"
import type { ReaderSettings } from "@/lib/reader/types"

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
  const hostRef = React.useRef<HTMLDivElement | null>(null)

  const handleSettingsChange = React.useCallback((next: ReaderSettings) => {
    setSettings(next)
    saveSettings(next)
  }, [])

  const handleEscape = React.useCallback(() => {
    setTocOpen(false)
    setSettingsOpen(false)
    setResetConfirmOpen(false)
    setNoteText(null)
  }, [])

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
  })

  const progress = useReaderProgress({
    bookId,
    userId,
    format: reader.format,
    resolved: reader.resolved,
    snapshot: reader.snapshot,
  })

  const shortcutsEnabled =
    reader.loadPhase === "ready" &&
    !tocOpen &&
    !settingsOpen &&
    !resetConfirmOpen &&
    noteText === null

  useReaderShortcuts(reader.engine, shortcutsEnabled)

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

  return (
    <>
      <ReaderShell
        engine={reader.engine}
        onBack={onBack}
        onMarkFinished={progress.markFinished}
        onMarkReading={progress.markReading}
        onNext={() => void reader.engine?.next()}
        onPrev={() => void reader.engine?.prev()}
        onResetConfirmOpenChange={setResetConfirmOpen}
        onResetProgress={() => {
          void progress.resetProgress()
        }}
        onSettingsChange={handleSettingsChange}
        onSettingsOpenChange={setSettingsOpen}
        onTocOpenChange={setTocOpen}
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
