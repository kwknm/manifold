import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  clearLocalProgress,
  loadLocalProgress,
  progressStorageKey,
  saveLocalProgress,
  type StoredProgress,
} from "@/lib/reader/progress-storage"

const sample = (overrides: Partial<StoredProgress> = {}): StoredProgress => ({
  version: 1,
  userId: "user-a",
  bookId: "book-1",
  location: { type: "epub", cfi: "epubcfi(/6/2!/4/2)" },
  percent: 20,
  status: "reading",
  baseUpdatedAt: null,
  dirty: true,
  localSeq: 1,
  ...overrides,
})

describe("progress-storage", () => {
  beforeEach(() => {
    localStorage.clear()
    vi.restoreAllMocks()
  })

  it("clears corrupt JSON and schema-invalid records", () => {
    const key = progressStorageKey("user-a", "book-1")
    localStorage.setItem(key, "{broken")
    expect(loadLocalProgress("user-a", "book-1")).toBeNull()
    expect(localStorage.getItem(key)).toBeNull()

    localStorage.setItem(key, JSON.stringify({ version: 1, userId: "user-a" }))
    expect(loadLocalProgress("user-a", "book-1")).toBeNull()
    expect(localStorage.getItem(key)).toBeNull()
  })

  it("does not throw when storage writes fail", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Quota exceeded", "QuotaExceededError")
    })
    expect(() => saveLocalProgress(sample())).not.toThrow()
    expect(saveLocalProgress(sample())).toBe(false)
  })

  it("isolates records by user id", () => {
    saveLocalProgress(sample({ userId: "user-a" }))
    saveLocalProgress(sample({ userId: "user-b", percent: 90 }))
    expect(loadLocalProgress("user-a", "book-1")?.percent).toBe(20)
    expect(loadLocalProgress("user-b", "book-1")?.percent).toBe(90)
    clearLocalProgress("user-a", "book-1")
    expect(loadLocalProgress("user-a", "book-1")).toBeNull()
    expect(loadLocalProgress("user-b", "book-1")?.percent).toBe(90)
  })
})
