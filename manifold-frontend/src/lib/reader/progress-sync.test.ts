import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ApiError } from "@/lib/api/client"
import type {
  PutReadingProgressPayload,
  ReadingProgressDto,
} from "@/lib/api/types"
import {
  ProgressSync,
  autoStatusForPercent,
  resolveInitialProgress,
  type ProgressSyncPut,
  type ServerProgressResult,
} from "@/lib/reader/progress-sync"
import type { StoredProgress } from "@/lib/reader/progress-storage"
import type { ReaderLocation } from "@/lib/reader/types"

const epubLocation = (cfi: string): ReaderLocation => ({
  type: "epub",
  cfi,
})

const localProgress = (
  overrides: Partial<StoredProgress> = {}
): StoredProgress => ({
  version: 1,
  userId: "user-1",
  bookId: "book-1",
  location: epubLocation("cfi-local"),
  percent: 25,
  status: "reading",
  baseUpdatedAt: "2026-12-23T10:00:00+00:00",
  dirty: false,
  localSeq: 1,
  ...overrides,
})

const serverDto = (
  overrides: Partial<ReadingProgressDto> = {}
): ReadingProgressDto => ({
  locationType: "epub",
  locationVersion: 1,
  location: JSON.stringify(epubLocation("cfi-server")),
  percent: 50,
  status: "reading",
  updatedAt: "2026-12-23T11:00:00+00:00",
  ...overrides,
})

const ok = (dto: ReadingProgressDto | null): ServerProgressResult => ({
  kind: "ok",
  dto,
})

const unavailable: ServerProgressResult = { kind: "unavailable" }

let nowCounter = 0
const canonicalFor = (payload: PutReadingProgressPayload): ReadingProgressDto => ({
  locationType: payload.locationType,
  locationVersion: 1,
  location: payload.location,
  percent: payload.percent ?? 0,
  status: payload.status,
  updatedAt: new Date(Date.now() + ++nowCounter).toISOString(),
})

describe("resolveInitialProgress matrix", () => {
  it("uses local location when server is unavailable", () => {
    const result = resolveInitialProgress(localProgress(), unavailable, "epub")
    expect(result.location).toEqual(epubLocation("cfi-local"))
    expect(result.percent).toBe(25)
    expect(result.shouldUpload).toBe(false)
  })

  it("uses local dirty location when server is unavailable", () => {
    const result = resolveInitialProgress(
      localProgress({ dirty: true }),
      unavailable,
      "epub"
    )
    expect(result.location).toEqual(epubLocation("cfi-local"))
    expect(result.shouldUpload).toBe(true)
  })

  it("opens start when local is absent and server has no row", () => {
    const result = resolveInitialProgress(null, ok(null), "epub")
    expect(result.location).toBeNull()
    expect(result.local).toBeNull()
  })

  it("opens start and resets clean local when server has no row", () => {
    const result = resolveInitialProgress(localProgress(), ok(null), "epub")
    expect(result.location).toBeNull()
    expect(result.local).toBeNull()
  })

  it("keeps local dirty location when server has no row and schedules upload", () => {
    const local = localProgress({ dirty: true })
    const result = resolveInitialProgress(local, ok(null), "epub")
    expect(result.location).toEqual(epubLocation("cfi-local"))
    expect(result.local).toBe(local)
    expect(result.shouldUpload).toBe(true)
  })

  it("uses server location when local is absent", () => {
    const result = resolveInitialProgress(
      null,
      ok(serverDto()),
      "epub",
      { userId: "user-1", bookId: "book-1" }
    )
    expect(result.location).toEqual(epubLocation("cfi-server"))
    expect(result.percent).toBe(50)
    expect(result.local?.baseUpdatedAt).toBe("2026-12-23T11:00:00+00:00")
    expect(result.local?.dirty).toBe(false)
  })

  it("uses server when clean local and server changed", () => {
    const result = resolveInitialProgress(localProgress(), ok(serverDto()), "epub")
    expect(result.location).toEqual(epubLocation("cfi-server"))
    expect(result.local?.location).toEqual(epubLocation("cfi-server"))
    expect(result.local?.baseUpdatedAt).toBe("2026-12-23T11:00:00+00:00")
    expect(result.conflict).toBe(false)
  })

  it("keeps local dirty when server did not change since base", () => {
    const local = localProgress({
      dirty: true,
      baseUpdatedAt: "2026-12-23T11:00:00+00:00",
    })
    const result = resolveInitialProgress(local, ok(serverDto()), "epub")
    expect(result.location).toEqual(epubLocation("cfi-local"))
    expect(result.shouldUpload).toBe(true)
    expect(result.conflict).toBe(false)
  })

  it("resolves conflict as server wins and clears dirty", () => {
    const local = localProgress({ dirty: true })
    const result = resolveInitialProgress(local, ok(serverDto()), "epub")
    expect(result.location).toEqual(epubLocation("cfi-server"))
    expect(result.status).toBe("reading")
    expect(result.conflict).toBe(true)
    expect(result.shouldUpload).toBe(false)
    expect(result.local?.dirty).toBe(false)
    expect(result.local?.baseUpdatedAt).toBe("2026-12-23T11:00:00+00:00")
    expect(result.local?.localSeq).toBe(local.localSeq + 1)
  })

  it("ignores a location of another format", () => {
    const result = resolveInitialProgress(
      localProgress({ location: { type: "pdf", page: 2 } }),
      unavailable,
      "epub"
    )
    expect(result.location).toBeNull()
  })
})

describe("autoStatusForPercent", () => {
  it.each([
    [99.49, "reading"],
    [99.5, "finished"],
    [null, "reading"],
  ])("maps %s to %s", (percent, status) => {
    expect(autoStatusForPercent(percent as number | null)).toBe(status)
  })
})

describe("ProgressSync queue", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-23T12:00:00Z"))
    localStorage.clear()
    nowCounter = 0
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it("serializes 20 rapid edits into one in-flight and one trailing PUT", async () => {
    const calls: PutReadingProgressPayload[] = []
    const deferred: { releaseFirst?: (value: ReadingProgressDto) => void } = {}
    const put = vi.fn<ProgressSyncPut>((payload) => {
      calls.push(payload)
      if (calls.length === 1) {
        return new Promise((resolve) => {
          deferred.releaseFirst = resolve
        })
      }
      return Promise.resolve(canonicalFor(payload))
    })

    const sync = new ProgressSync({
      userId: "user-1",
      bookId: "book-1",
      format: "epub",
      initial: null,
      put,
      debounceMs: 1500,
      minIntervalMs: 5000,
    })

    for (let i = 0; i < 20; i += 1) {
      sync.recordUserNavigation(epubLocation(`cfi-${i}`), i)
    }
    await vi.advanceTimersByTimeAsync(1499)
    expect(calls).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(1)
    expect(calls).toHaveLength(1)
    expect(calls[0].location).toContain("cfi-19")

    sync.recordUserNavigation(epubLocation("cfi-final"), 99)
    await vi.advanceTimersByTimeAsync(5000)
    expect(calls).toHaveLength(1)

    deferred.releaseFirst?.(canonicalFor(calls[0]))
    await vi.advanceTimersByTimeAsync(1)
    expect(calls).toHaveLength(2)
    expect(calls[1].location).toContain("cfi-final")
    sync.destroy()
  })

  it("does not clear dirty or overwrite newer edits when an older response arrives", async () => {
    const deferred: { release?: (value: ReadingProgressDto) => void } = {}
    const put = vi.fn<ProgressSyncPut>(
      () =>
        new Promise((resolve) => {
          deferred.release = resolve
        })
    )
    const sync = new ProgressSync({
      userId: "user-1",
      bookId: "book-1",
      format: "epub",
      initial: null,
      put,
      debounceMs: 0,
      minIntervalMs: 5000,
    })

    sync.recordUserNavigation(epubLocation("cfi-old"), 10)
    await vi.advanceTimersByTimeAsync(0)
    const firstPayload: PutReadingProgressPayload = {
      locationType: "epub",
      locationVersion: 1,
      location: JSON.stringify(epubLocation("cfi-old")),
      percent: 10,
      status: "reading",
    }

    sync.recordUserNavigation(epubLocation("cfi-new"), 20)
    deferred.release?.(canonicalFor(firstPayload))
    await vi.advanceTimersByTimeAsync(0)

    const current = sync.getProgress()
    expect(current?.dirty).toBe(true)
    expect(current?.location).toEqual(epubLocation("cfi-new"))
    expect(current?.localSeq).toBeGreaterThan(1)
    sync.destroy()
  })

  it("stops automatic retries after a 400 response", async () => {
    const put = vi.fn<ProgressSyncPut>(() =>
      Promise.reject(new ApiError(400, "bad location"))
    )
    const sync = new ProgressSync({
      userId: "user-1",
      bookId: "book-1",
      format: "epub",
      initial: null,
      put,
      debounceMs: 0,
      minIntervalMs: 0,
    })

    sync.recordUserNavigation(epubLocation("cfi-1"), 10)
    await vi.advanceTimersByTimeAsync(0)
    expect(put).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(60_000)
    expect(put).toHaveBeenCalledTimes(1)
    expect(sync.getProgress()?.dirty).toBe(true)
    sync.destroy()
  })

  it("backs off with growing delays on transient failures", async () => {
    const put = vi.fn<ProgressSyncPut>(() =>
      Promise.reject(new ApiError(503, "unavailable"))
    )
    const sync = new ProgressSync({
      userId: "user-1",
      bookId: "book-1",
      format: "epub",
      initial: null,
      put,
      debounceMs: 1500,
      minIntervalMs: 5000,
    })

    sync.recordUserNavigation(epubLocation("cfi-1"), 10)
    await vi.advanceTimersByTimeAsync(1500)
    expect(put).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(4999)
    expect(put).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(put).toHaveBeenCalledTimes(2)

    await vi.advanceTimersByTimeAsync(14999)
    expect(put).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(put).toHaveBeenCalledTimes(3)

    expect(sync.getProgress()?.dirty).toBe(true)
    sync.destroy()
  })

  it("flush keepalive sends without a component signal", async () => {
    const put = vi.fn<ProgressSyncPut>((payload) =>
      Promise.resolve(canonicalFor(payload))
    )
    const sync = new ProgressSync({
      userId: "user-1",
      bookId: "book-1",
      format: "epub",
      initial: localProgress({ dirty: true }),
      put,
    })

    await sync.flush({ keepalive: true })

    expect(put).toHaveBeenCalledTimes(1)
    expect(put.mock.calls[0][1]).toEqual({
      signal: undefined,
      keepalive: true,
    })
    sync.destroy()
  })

  it("recordPercentReady updates percent and preserves explicit status", () => {
    const sync = new ProgressSync({
      userId: "user-1",
      bookId: "book-1",
      format: "epub",
      initial: localProgress({
        percent: null,
        status: "finished",
        dirty: false,
        location: epubLocation("cfi-local"),
      }),
      put: vi.fn<ProgressSyncPut>(),
    })

    sync.recordPercentReady(42.3)

    const current = sync.getProgress()
    expect(current?.percent).toBe(42.3)
    expect(current?.status).toBe("finished")
    expect(current?.dirty).toBe(true)
    sync.destroy()
  })
})
