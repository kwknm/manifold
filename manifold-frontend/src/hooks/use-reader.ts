import * as React from "react"

import { getBookFile } from "@/lib/api/books"
import type { BookFile } from "@/lib/api/types"
import { detectBookFormat } from "@/lib/book-format"
import {
  LARGE_FILE_WARN_BYTES,
  LARGE_FILE_WARN_BYTES_MOBILE,
  isReaderFormatSupported,
} from "@/lib/reader/config"
import { createReaderEngine } from "@/lib/reader/engine-factory"
import {
  LargeFileConfirmationError,
  loadBookFile,
  type LoadedBookFile,
} from "@/lib/reader/load-book-file"
import {
  clearLocalProgress,
  loadLocalProgress,
  saveLocalProgress,
} from "@/lib/reader/progress-storage"
import {
  resolveInitialProgress,
  type ResolvedInitialProgress,
  type ServerProgressResult,
} from "@/lib/reader/progress-sync"
import type {
  BookFormat,
  ReaderEngine,
  ReaderSettings,
  ReaderSnapshot,
  ReaderTextSelection,
} from "@/lib/reader/types"
import { useIsMobile } from "@/hooks/use-mobile"

const EMPTY_SNAPSHOT: ReaderSnapshot = {
  revision: 0,
  phase: "mounting",
  location: null,
  percent: null,
  toc: [],
  lastNavigation: "restore",
  error: null,
}

export type ReaderLoadPhase =
  | "idle"
  | "loading"
  | "large"
  | "ready"
  | "error"

export type UseReaderOptions = {
  bookId: string
  userId: string
  hostRef: React.RefObject<HTMLDivElement | null>
  file: BookFile | undefined
  progressResult: ServerProgressResult | undefined
  settings: ReaderSettings
  fallbackTitle?: string
  onEscape?: () => void
  onOpenNote?: (text: string) => void
  onContentPointerDown?: () => void
  onTextSelected?: (selection: ReaderTextSelection) => void
  onHighlightClick?: (noteId: string) => void
  onSelectionError?: (message: string) => void
  navigationBlocked?: boolean
}

export type UseReaderResult = {
  format: BookFormat | null
  loadedFile: LoadedBookFile | null
  resolved: ResolvedInitialProgress | null
  loadPhase: ReaderLoadPhase
  loadError: string | null
  largeFileBytes: number | null
  loadProgress: { loadedBytes: number; expectedBytes: number | null } | null
  engine: ReaderEngine | null
  snapshot: ReaderSnapshot
  acceptLargeFile: () => void
  retry: () => void
}

export function useReader(options: UseReaderOptions): UseReaderResult {
  const { bookId, userId, file, progressResult, settings } = options
  const { hostRef } = options
  const isMobile = useIsMobile()
  const largeThreshold = isMobile
    ? LARGE_FILE_WARN_BYTES_MOBILE
    : LARGE_FILE_WARN_BYTES

  const engineRef = React.useRef<ReaderEngine | null>(null)
  const settingsRef = React.useRef(settings)
  const onEscapeRef = React.useRef(options.onEscape)
  const onOpenNoteRef = React.useRef(options.onOpenNote)
  const onContentPointerDownRef = React.useRef(options.onContentPointerDown)
  const onTextSelectedRef = React.useRef(options.onTextSelected)
  const onHighlightClickRef = React.useRef(options.onHighlightClick)
  const onSelectionErrorRef = React.useRef(options.onSelectionError)
  const navigationBlockedRef = React.useRef(options.navigationBlocked ?? false)
  const fallbackTitleRef = React.useRef(options.fallbackTitle)

  React.useEffect(() => {
    settingsRef.current = settings
    onEscapeRef.current = options.onEscape
    onOpenNoteRef.current = options.onOpenNote
    onContentPointerDownRef.current = options.onContentPointerDown
    onTextSelectedRef.current = options.onTextSelected
    onHighlightClickRef.current = options.onHighlightClick
    onSelectionErrorRef.current = options.onSelectionError
    navigationBlockedRef.current = options.navigationBlocked ?? false
    fallbackTitleRef.current = options.fallbackTitle
  }, [
    settings,
    options.onEscape,
    options.onOpenNote,
    options.onContentPointerDown,
    options.onTextSelected,
    options.onHighlightClick,
    options.onSelectionError,
    options.navigationBlocked,
    options.fallbackTitle,
  ])

  const [loadedFile, setLoadedFile] = React.useState<LoadedBookFile | null>(
    null
  )
  const [loadError, setLoadError] = React.useState<string | null>(null)
  const [explicitLargeBytes, setExplicitLargeBytes] = React.useState<
    number | null
  >(null)
  const [acceptedLargeFile, setAcceptedLargeFile] = React.useState(false)
  const [reloadToken, setReloadToken] = React.useState(0)
  const [loadProgress, setLoadProgress] = React.useState<{
    loadedBytes: number
    expectedBytes: number | null
  } | null>(null)
  const [engine, setEngine] = React.useState<ReaderEngine | null>(null)
  const appliedSettingsRef = React.useRef<{
    engine: ReaderEngine
    settings: ReaderSettings
  } | null>(null)

  const format = React.useMemo<BookFormat | null>(() => {
    if (!file) {
      return null
    }
    return detectBookFormat(file.fileName, file.contentType)
  }, [file])

  const knownLargeBytes =
    file?.sizeBytes !== undefined &&
    file.sizeBytes !== null &&
    file.sizeBytes > largeThreshold &&
    !acceptedLargeFile
      ? file.sizeBytes
      : null
  const largeFileBytes = explicitLargeBytes ?? knownLargeBytes

  React.useEffect(() => {
    if (!file || !format || !isReaderFormatSupported(format) || largeFileBytes !== null) {
      return undefined
    }

    const controller = new AbortController()
    let active = true

    void loadBookFile({
      file,
      signal: controller.signal,
      largeFileThresholdBytes: largeThreshold,
      allowLargeFile: acceptedLargeFile,
      refreshFile: () => getBookFile(bookId, controller.signal),
      onProgress: (loadedBytes, expectedBytes) => {
        if (active) {
          setLoadProgress({ loadedBytes, expectedBytes })
        }
      },
    })
      .then((loaded) => {
        if (!active) {
          return
        }
        setLoadedFile(loaded)
        setLoadError(null)
        setExplicitLargeBytes(null)
      })
      .catch((error: unknown) => {
        if (!active) {
          return
        }

        if (error instanceof DOMException && error.name === "AbortError") {
          return
        }

        if (error instanceof LargeFileConfirmationError) {
          setExplicitLargeBytes(error.sizeBytes)
          return
        }

        setLoadError(
          error instanceof Error && error.message
            ? error.message
            : "Could not load the book file."
        )
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [
    bookId,
    file,
    format,
    largeFileBytes,
    largeThreshold,
    acceptedLargeFile,
    reloadToken,
  ])

  const resolved = React.useMemo<ResolvedInitialProgress | null>(() => {
    if (!loadedFile || !progressResult || !userId) {
      return null
    }

    const local = loadLocalProgress(userId, bookId)
    return resolveInitialProgress(local, progressResult, loadedFile.format, {
      userId,
      bookId,
    })
  }, [loadedFile, progressResult, userId, bookId])

  React.useEffect(() => {
    if (!resolved) {
      return
    }

    if (resolved.local) {
      saveLocalProgress(resolved.local)
    } else {
      clearLocalProgress(userId, bookId)
    }
  }, [resolved, userId, bookId])

  const subscribeSnapshot = React.useCallback(
    (listener: () => void) =>
      engine ? engine.subscribe(listener) : () => undefined,
    [engine]
  )
  const getSnapshot = React.useCallback(
    () => (engine ? engine.getSnapshot() : EMPTY_SNAPSHOT),
    [engine]
  )
  const snapshot = React.useSyncExternalStore(
    subscribeSnapshot,
    getSnapshot,
    getSnapshot
  )

  React.useEffect(() => {
    const host = hostRef.current

    if (!host || !loadedFile || !resolved || !isReaderFormatSupported(loadedFile.format)) {
      return undefined
    }

    const mountNode = document.createElement("div")
    mountNode.style.width = "100%"
    mountNode.style.height = "100%"
    host.appendChild(mountNode)

    const created = createReaderEngine(loadedFile.format, {
      blob: loadedFile.blob,
      fallbackTitle: fallbackTitleRef.current,
      onEscape: () => onEscapeRef.current?.(),
      onOpenNote: (text) => onOpenNoteRef.current?.(text),
      onContentPointerDown: () => onContentPointerDownRef.current?.(),
      onTextSelected: (selection) => onTextSelectedRef.current?.(selection),
      onHighlightClick: (noteId) => onHighlightClickRef.current?.(noteId),
      onSelectionError: (message) => onSelectionErrorRef.current?.(message),
      isNavigationBlocked: () => navigationBlockedRef.current,
    })
    engineRef.current = created
    appliedSettingsRef.current = {
      engine: created,
      settings: settingsRef.current,
    }

    let cancelled = false
    void Promise.resolve().then(() => {
      if (!cancelled) {
        setEngine(created)
      }
    })
    void created.mount(mountNode, resolved.location, settingsRef.current)

    return () => {
      cancelled = true
      if (engineRef.current === created) {
        engineRef.current = null
      }
      mountNode.remove()
      void created.destroy()
      void Promise.resolve().then(() => {
        setEngine((current) => (current === created ? null : current))
      })
    }
  }, [loadedFile, resolved, hostRef])

  React.useEffect(() => {
    const current = engineRef.current
    if (!current || appliedSettingsRef.current?.engine !== current) {
      return
    }

    if (appliedSettingsRef.current.settings === settings) {
      return
    }

    appliedSettingsRef.current = { engine: current, settings }
    void current.applySettings(settings)
  }, [settings])

  const loadPhase: ReaderLoadPhase = loadedFile
    ? "ready"
    : loadError
      ? "error"
      : largeFileBytes !== null
        ? "large"
        : !file || !format || !isReaderFormatSupported(format)
          ? "idle"
          : "loading"

  const acceptLargeFile = React.useCallback(() => {
    setAcceptedLargeFile(true)
    setExplicitLargeBytes(null)
    setReloadToken((value) => value + 1)
  }, [])

  const retry = React.useCallback(() => {
    setLoadedFile(null)
    setLoadError(null)
    setLoadProgress(null)
    setExplicitLargeBytes(null)
    setReloadToken((value) => value + 1)
  }, [])

  return {
    format,
    loadedFile,
    resolved,
    loadPhase,
    loadError,
    largeFileBytes,
    loadProgress,
    engine,
    snapshot,
    acceptLargeFile,
    retry,
  }
}
