import * as React from "react"
import { useQueryClient } from "@tanstack/react-query"

import { refreshSession } from "@/lib/api/client"
import type { ReadingProgressDto, ReadingStatus } from "@/lib/api/types"
import {
  KEEPALIVE_EXPIRY_MARGIN_MS,
  REFRESH_EXPIRY_MARGIN_MS,
  isReaderFormatSupported,
} from "@/lib/reader/config"
import {
  ProgressSync,
  type ProgressSyncState,
  type ResolvedInitialProgress,
} from "@/lib/reader/progress-sync"
import {
  getAccessTokenExpiresAtMs,
  getRefreshToken,
} from "@/lib/api/session"
import type {
  BookFormat,
  ReaderLocation,
  ReaderSnapshot,
} from "@/lib/reader/types"

export type UseReaderProgressOptions = {
  bookId: string
  userId: string
  format: BookFormat | null
  resolved: ResolvedInitialProgress | null
  snapshot: ReaderSnapshot
}

export type UseReaderProgressResult = {
  syncState: ProgressSyncState
  markFinished: () => void
  markReading: () => void
  resetProgress: () => Promise<void>
}

export function useReaderProgress(
  options: UseReaderProgressOptions
): UseReaderProgressResult {
  const { bookId, userId, format, resolved, snapshot } = options
  const queryClient = useQueryClient()
  const syncRef = React.useRef<ProgressSync | null>(null)
  const snapshotRef = React.useRef(snapshot)
  const previousSnapshotRef = React.useRef<ReaderSnapshot | null>(null)
  const [syncState, setSyncState] = React.useState<ProgressSyncState>({
    status: "idle",
  })

  React.useEffect(() => {
    snapshotRef.current = snapshot
  }, [snapshot])

  React.useEffect(() => {
    if (!resolved || !format || !userId || !isReaderFormatSupported(format)) {
      return undefined
    }

    const sync = new ProgressSync({
      userId,
      bookId,
      format,
      initial: resolved.local,
      onStateChange: (state) => setSyncState(state),
      onCanonical: (dto: ReadingProgressDto) => {
        queryClient.setQueryData(["reading-progress", bookId], dto)
        void queryClient.invalidateQueries({ queryKey: ["books"] })
        void queryClient.invalidateQueries({
          queryKey: ["reading-plan", bookId],
        })
      },
    })
    syncRef.current = sync
    previousSnapshotRef.current = null

    return () => {
      if (syncRef.current === sync) {
        syncRef.current = null
      }
      const phase = snapshotRef.current.phase
      if (phase === "ready") {
        void sync.flush({ timeoutMs: 10_000 }).finally(() => sync.destroy())
      } else {
        sync.destroy()
      }
    }
  }, [bookId, userId, format, resolved, queryClient])

  React.useEffect(() => {
    const sync = syncRef.current
    if (!sync) {
      previousSnapshotRef.current = snapshot
      return
    }

    const previous = previousSnapshotRef.current
    previousSnapshotRef.current = snapshot

    if (snapshot.phase !== "ready" || snapshot.location === null) {
      return
    }

    const revisionChanged =
      previous === null || previous.revision !== snapshot.revision

    if (!revisionChanged) {
      return
    }

    if (snapshot.lastNavigation === "user") {
      sync.recordUserNavigation(snapshot.location, snapshot.percent)
      return
    }

    if (
      snapshot.lastNavigation === "layout" &&
      previous !== null &&
      previous.percent === null &&
      snapshot.percent !== null
    ) {
      sync.recordPercentReady(snapshot.percent)
    }
  }, [snapshot, resolved])

  React.useEffect(() => {
    if (!resolved?.shouldUpload) {
      return
    }
    const sync = syncRef.current
    if (sync && snapshotRef.current.phase === "ready") {
      void sync.flush()
    }
  }, [resolved, snapshot.phase])

  React.useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState !== "hidden") {
        return
      }

      const sync = syncRef.current
      if (!sync?.getProgress()?.dirty) {
        return
      }

      void (async () => {
        try {
          const expiresAt = getAccessTokenExpiresAtMs()
          const expiringSoon =
            expiresAt === null ||
            expiresAt - Date.now() <= REFRESH_EXPIRY_MARGIN_MS

          if (expiringSoon) {
            if (!getRefreshToken()) {
              return
            }
            const refreshed = await refreshSession()
            if (!refreshed) {
              return
            }
          }

          await sync.flush({ timeoutMs: 10_000 })
        } catch {
          // A transient refresh/network failure leaves the local dirty record.
        }
      })()
    }

    const handlePageHide = () => {
      const sync = syncRef.current
      if (!sync?.getProgress()?.dirty) {
        return
      }

      const expiresAt = getAccessTokenExpiresAtMs()
      if (
        expiresAt !== null &&
        expiresAt - Date.now() > KEEPALIVE_EXPIRY_MARGIN_MS
      ) {
        void sync.flush({ keepalive: true })
      }
    }

    document.addEventListener("visibilitychange", handleVisibility)
    window.addEventListener("pagehide", handlePageHide)

    return () => {
      document.removeEventListener("visibilitychange", handleVisibility)
      window.removeEventListener("pagehide", handlePageHide)
    }
  }, [])

  const setStatus = React.useCallback(
    (status: ReadingStatus) => {
      const sync = syncRef.current
      if (!sync) {
        return
      }

      const location: ReaderLocation | null =
        snapshotRef.current.location ?? resolved?.location ?? null
      const percent = snapshotRef.current.percent ?? resolved?.percent ?? null
      sync.setExplicitStatus(status, location, percent)
    },
    [resolved]
  )

  const markFinished = React.useCallback(() => {
    setStatus("finished")
  }, [setStatus])

  const markReading = React.useCallback(() => {
    setStatus("reading")
  }, [setStatus])

  const resetProgress = React.useCallback(async () => {
    const sync = syncRef.current
    if (sync) {
      await sync.resetRemote()
    }
    queryClient.setQueryData(["reading-progress", bookId], null)
    await queryClient.invalidateQueries({ queryKey: ["books"] })
    await queryClient.invalidateQueries({ queryKey: ["reading-plan", bookId] })
  }, [bookId, queryClient])

  return {
    syncState,
    markFinished,
    markReading,
    resetProgress,
  }
}
