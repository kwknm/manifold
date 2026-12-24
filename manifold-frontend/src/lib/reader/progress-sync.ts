import {
  deleteReadingProgress,
  putReadingProgress,
} from "@/lib/api/books"
import { isApiError } from "@/lib/api/client"
import type {
  PutReadingProgressPayload,
  ReadingProgressDto,
  ReadingStatus,
} from "@/lib/api/types"
import {
  PROGRESS_BACKOFF_MS,
  PROGRESS_DEBOUNCE_MS,
  PROGRESS_MIN_INTERVAL_MS,
} from "@/lib/reader/config"
import {
  decodeLocation,
  decodeProgressDto,
  serializeLocation,
} from "@/lib/reader/location-codec"
import {
  clearLocalProgress,
  saveLocalProgress,
} from "@/lib/reader/progress-storage"
import type { StoredProgress } from "@/lib/reader/progress-storage"
import type { BookFormat, ReaderLocation } from "@/lib/reader/types"

export type ServerProgressResult =
  | { kind: "ok"; dto: ReadingProgressDto | null }
  | { kind: "unavailable" }

export type ResolvedInitialProgress = {
  location: ReaderLocation | null
  percent: number | null
  status: ReadingStatus
  local: StoredProgress | null
  shouldUpload: boolean
  conflict: boolean
}

function roundPercent(percent: number | null): number | null {
  if (percent === null || !Number.isFinite(percent)) {
    return null
  }

  return Math.round(Math.min(100, Math.max(0, percent)) * 100) / 100
}

export function autoStatusForPercent(percent: number | null): ReadingStatus {
  return percent !== null && percent >= 99.5 ? "finished" : "reading"
}

function matchesFormat(location: ReaderLocation, format: BookFormat) {
  return location.type === format
}

export function resolveInitialProgress(
  local: StoredProgress | null,
  serverResult: ServerProgressResult,
  expectedFormat: BookFormat,
  identity: { userId: string; bookId: string } = { userId: "", bookId: "" }
): ResolvedInitialProgress {
  const safeLocalLocation =
    local && matchesFormat(local.location, expectedFormat)
      ? local.location
      : null

  if (serverResult.kind === "unavailable") {
    return {
      location: safeLocalLocation,
      percent: local?.percent ?? null,
      status: local?.status ?? "reading",
      local,
      shouldUpload: local?.dirty === true,
      conflict: false,
    }
  }

  const dto = serverResult.dto

  if (dto === null) {
    if (local === null) {
      return {
        location: null,
        percent: null,
        status: "reading",
        local: null,
        shouldUpload: false,
        conflict: false,
      }
    }

    if (local.dirty) {
      return {
        location: safeLocalLocation,
        percent: local.percent,
        status: local.status,
        local,
        shouldUpload: true,
        conflict: false,
      }
    }

    return {
      location: null,
      percent: null,
      status: "reading",
      local: null,
      shouldUpload: false,
      conflict: false,
    }
  }

  const decoded = decodeProgressDto(dto, expectedFormat)

  if (local === null) {
    if (!decoded) {
      return {
        location: null,
        percent: null,
        status: "reading",
        local: null,
        shouldUpload: false,
        conflict: false,
      }
    }

    return {
      location: decoded.location,
      percent: decoded.percent,
      status: decoded.status,
      local: {
        version: 1,
        userId: identity.userId,
        bookId: identity.bookId,
        location: decoded.location,
        percent: decoded.percent,
        status: decoded.status,
        baseUpdatedAt: dto.updatedAt,
        dirty: false,
        localSeq: 0,
      },
      shouldUpload: false,
      conflict: false,
    }
  }

  if (local.dirty) {
    if (dto.updatedAt === local.baseUpdatedAt) {
      return {
        location: safeLocalLocation,
        percent: local.percent,
        status: local.status,
        local,
        shouldUpload: true,
        conflict: false,
      }
    }

    if (!decoded) {
      return {
        location: null,
        percent: null,
        status: "reading",
        local: { ...local, dirty: false, baseUpdatedAt: dto.updatedAt },
        shouldUpload: false,
        conflict: true,
      }
    }

    return {
      location: decoded.location,
      percent: decoded.percent,
      status: decoded.status,
      local: {
        ...local,
        location: decoded.location,
        percent: decoded.percent,
        status: decoded.status,
        baseUpdatedAt: dto.updatedAt,
        dirty: false,
        localSeq: local.localSeq + 1,
      },
      shouldUpload: false,
      conflict: true,
    }
  }

  if (!decoded) {
    return {
      location: null,
      percent: null,
      status: "reading",
      local,
      shouldUpload: false,
      conflict: false,
    }
  }

  return {
    location: decoded.location,
    percent: decoded.percent,
    status: decoded.status,
    local: {
      ...local,
      location: decoded.location,
      percent: decoded.percent,
      status: decoded.status,
      baseUpdatedAt: dto.updatedAt,
      dirty: false,
    },
    shouldUpload: false,
    conflict: false,
  }
}

export type ProgressSyncState = {
  status: "idle" | "saving" | "saved" | "error"
}

export type ProgressSyncPut = (
  payload: PutReadingProgressPayload,
  options?: { signal?: AbortSignal; keepalive?: boolean }
) => Promise<ReadingProgressDto>

export type ProgressSyncOptions = {
  userId: string
  bookId: string
  format: BookFormat
  initial: StoredProgress | null
  put?: ProgressSyncPut
  onStateChange?: (state: ProgressSyncState) => void
  onCanonical?: (dto: ReadingProgressDto) => void
  debounceMs?: number
  minIntervalMs?: number
  now?: () => number
  timers?: {
    setTimeout: (handler: () => void, timeout: number) => ReturnType<typeof setTimeout>
    clearTimeout: (handle: ReturnType<typeof setTimeout>) => void
  }
}

type AttemptOptions = {
  keepalive?: boolean
  ignoreThrottle?: boolean
  timeoutMs?: number
}

function payloadFrom(progress: StoredProgress): PutReadingProgressPayload {
  return {
    locationType: progress.location.type,
    locationVersion: 1,
    location: serializeLocation(progress.location),
    percent: roundPercent(progress.percent),
    status: progress.status,
  }
}

function payloadKey(payload: PutReadingProgressPayload) {
  return `${payload.locationType}|${payload.location}|${payload.percent}|${payload.status}`
}

export class ProgressSync {
  private current: StoredProgress | null
  private readonly userId: string
  private readonly bookId: string
  private readonly format: BookFormat
  private readonly put: ProgressSyncPut
  private readonly onStateChange?: (state: ProgressSyncState) => void
  private readonly onCanonical?: (dto: ReadingProgressDto) => void
  private readonly debounceMs: number
  private readonly minIntervalMs: number
  private readonly now: () => number
  private readonly setTimer: (
    handler: () => void,
    timeout: number
  ) => ReturnType<typeof setTimeout>
  private readonly clearTimerFn: (handle: ReturnType<typeof setTimeout>) => void

  private timer: ReturnType<typeof setTimeout> | null = null
  private inFlight: Promise<void> | null = null
  private lastStartAt = 0
  private backoffAttempt = 0
  private blockedPayloadKey: string | null = null
  private destroyed = false
  private warnedLongLocation = false

  constructor(options: ProgressSyncOptions) {
    this.userId = options.userId
    this.bookId = options.bookId
    this.format = options.format
    this.current = options.initial
    this.put =
      options.put ??
      ((payload, putOptions) =>
        putReadingProgress(this.bookId, payload, putOptions))
    this.onStateChange = options.onStateChange
    this.onCanonical = options.onCanonical
    this.debounceMs = options.debounceMs ?? PROGRESS_DEBOUNCE_MS
    this.minIntervalMs = options.minIntervalMs ?? PROGRESS_MIN_INTERVAL_MS
    this.now = options.now ?? (() => Date.now())
    this.setTimer = options.timers?.setTimeout ?? ((handler, timeout) => setTimeout(handler, timeout))
    this.clearTimerFn = options.timers?.clearTimeout ?? ((handle) => clearTimeout(handle))
  }

  getProgress() {
    return this.current
  }

  private emitState(status: ProgressSyncState["status"]) {
    this.onStateChange?.({ status })
  }

  private persist() {
    if (this.current) {
      saveLocalProgress(this.current)
    }
  }

  private sequence() {
    return (this.current?.localSeq ?? 0) + 1
  }

  private record(
    next: Omit<StoredProgress, "version" | "userId" | "bookId" | "localSeq">
  ): StoredProgress | null {
    if (next.location.type !== this.format) {
      return null
    }

    const progress: StoredProgress = {
      ...next,
      version: 1,
      userId: this.userId,
      bookId: this.bookId,
      localSeq: this.sequence(),
    }

    this.current = progress
    this.persist()
    return progress
  }

  recordUserNavigation(location: ReaderLocation, percent: number | null) {
    if (location.type !== this.format) {
      return
    }

    const rounded = roundPercent(percent)

    this.record({
      location,
      percent: rounded,
      status: autoStatusForPercent(rounded),
      baseUpdatedAt: this.current?.baseUpdatedAt ?? null,
      dirty: true,
    })

    this.blockedPayloadKey = null
    this.backoffAttempt = 0
    this.scheduleAfter(this.debounceMs)
  }

  recordPercentReady(percent: number | null) {
    if (!this.current || this.current.percent !== null || percent === null) {
      return
    }

    const rounded = roundPercent(percent)

    if (rounded === null) {
      return
    }

    this.record({
      location: this.current.location,
      percent: rounded,
      status: this.current.status,
      baseUpdatedAt: this.current.baseUpdatedAt,
      dirty: true,
    })

    this.scheduleAfter(this.debounceMs)
  }

  setExplicitStatus(
    status: ReadingStatus,
    location: ReaderLocation | null,
    percent: number | null
  ) {
    const targetLocation =
      location && location.type === this.format
        ? location
        : this.current?.location ?? null

    if (!targetLocation) {
      return
    }

    this.record({
      location: targetLocation,
      percent: roundPercent(percent ?? this.current?.percent ?? null),
      status,
      baseUpdatedAt: this.current?.baseUpdatedAt ?? null,
      dirty: true,
    })

    this.blockedPayloadKey = null
    this.backoffAttempt = 0
    this.clearTimer()
    void this.attemptSend()
  }

  async resetRemote() {
    this.clearTimer()
    await deleteReadingProgress(this.bookId)
    this.current = null
    clearLocalProgress(this.userId, this.bookId)
    this.blockedPayloadKey = null
    this.backoffAttempt = 0
    this.emitState("idle")
  }

  private clearTimer() {
    if (this.timer !== null) {
      this.clearTimerFn(this.timer)
      this.timer = null
    }
  }

  private scheduleAfter(delayMs: number) {
    if (this.destroyed) {
      return
    }

    this.clearTimer()
    this.timer = this.setTimer(() => {
      this.timer = null
      void this.attemptSend()
    }, Math.max(0, delayMs))
  }

  private scheduleTrailing() {
    const elapsed = this.now() - this.lastStartAt
    const wait = Math.max(0, this.minIntervalMs - elapsed)
    this.scheduleAfter(wait)
  }

  private async attemptSend(options: AttemptOptions = {}): Promise<void> {
    if (this.destroyed || !this.current || !this.current.dirty) {
      return
    }

    if (this.inFlight) {
      if (!options.keepalive) {
        await this.inFlight
        if (!this.destroyed && this.current?.dirty && !options.ignoreThrottle) {
          this.scheduleTrailing()
        }
      }
      return
    }

    let payload: PutReadingProgressPayload

    try {
      payload = payloadFrom(this.current)
    } catch {
      if (!this.warnedLongLocation) {
        this.warnedLongLocation = true
        console.warn("Reading location exceeds the progress limit and was skipped.")
      }
      return
    }

    const sentSeq = this.current.localSeq
    const key = payloadKey(payload)

    if (this.blockedPayloadKey === key) {
      return
    }

    if (!options.ignoreThrottle) {
      const elapsed = this.now() - this.lastStartAt
      if (this.lastStartAt > 0 && elapsed < this.minIntervalMs) {
        this.scheduleAfter(this.minIntervalMs - elapsed)
        return
      }
    }

    this.clearTimer()
    this.lastStartAt = this.now()
    this.emitState("saving")

    let timeoutHandle: ReturnType<typeof setTimeout> | null = null
    let controller: AbortController | null = null

    if (options.timeoutMs && !options.keepalive) {
      controller = new AbortController()
      timeoutHandle = this.setTimer(() => controller?.abort(), options.timeoutMs)
    }

    const run = async () => {
      try {
        const canonical = await this.put(payload, {
          signal: controller?.signal,
          keepalive: options.keepalive,
        })

        if (this.destroyed || !this.current) {
          return
        }

        const previous = this.current
        const canonicalLocation = decodeLocation(
          canonical.location,
          previous.location.type
        )

        if (previous.localSeq === sentSeq) {
          this.current = {
            ...previous,
            location: canonicalLocation ?? previous.location,
            percent: roundPercent(canonical.percent) ?? 0,
            status: canonical.status,
            baseUpdatedAt: canonical.updatedAt,
            dirty: false,
          }
        } else {
          this.current = {
            ...previous,
            baseUpdatedAt: canonical.updatedAt,
          }
        }

        this.persist()
        this.onCanonical?.(canonical)
        this.backoffAttempt = 0
        this.blockedPayloadKey = null

        if (this.current.dirty) {
          this.emitState("saving")
          this.scheduleTrailing()
        } else {
          this.emitState("saved")
        }
      } catch (error) {
        if (this.destroyed) {
          return
        }

        if (isApiError(error) && error.status === 400) {
          this.blockedPayloadKey = key
          this.emitState("error")
          return
        }

        if (isApiError(error) && error.status === 401) {
          this.emitState("error")
          return
        }

        const delay =
          PROGRESS_BACKOFF_MS[
            Math.min(this.backoffAttempt, PROGRESS_BACKOFF_MS.length - 1)
          ]
        this.backoffAttempt = Math.min(
          this.backoffAttempt + 1,
          PROGRESS_BACKOFF_MS.length
        )
        this.emitState("error")
        this.scheduleAfter(delay)
      } finally {
        if (timeoutHandle !== null) {
          this.clearTimerFn(timeoutHandle)
        }
      }
    }

    const promise = run().finally(() => {
      if (this.inFlight === promise) {
        this.inFlight = null
      }
    })
    this.inFlight = promise
    await promise
  }

  async flush(options: AttemptOptions = {}): Promise<void> {
    this.clearTimer()

    if (this.destroyed || !this.current?.dirty) {
      return
    }

    if (this.inFlight) {
      if (options.keepalive) {
        return
      }

      await this.inFlight
      if (!this.current?.dirty || this.destroyed) {
        return
      }
    }

    await this.attemptSend({
      ...options,
      ignoreThrottle: options.ignoreThrottle ?? true,
    })
  }

  destroy() {
    this.destroyed = true
    this.clearTimer()
  }
}
