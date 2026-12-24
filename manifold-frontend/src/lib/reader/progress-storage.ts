import { z } from "zod"

import { readerLocationSchema } from "@/lib/reader/location-codec"
import type { ReaderLocation } from "@/lib/reader/types"
import type { ReadingStatus } from "@/lib/api/types"

export type StoredProgress = {
  version: 1
  userId: string
  bookId: string
  location: ReaderLocation
  percent: number | null
  status: ReadingStatus
  baseUpdatedAt: string | null
  dirty: boolean
  localSeq: number
}

const storedProgressSchema = z.object({
  version: z.literal(1),
  userId: z.string().min(1),
  bookId: z.string().min(1),
  location: readerLocationSchema,
  percent: z.number().min(0).max(100).nullable(),
  status: z.enum(["reading", "finished"]),
  baseUpdatedAt: z.string().nullable(),
  dirty: z.boolean(),
  localSeq: z.number().int().min(0),
})

export function progressStorageKey(userId: string, bookId: string) {
  return `manifold:reader:progress:v1:${userId}:${bookId}`
}

export function loadLocalProgress(
  userId: string,
  bookId: string
): StoredProgress | null {
  const key = progressStorageKey(userId, bookId)

  try {
    const raw = localStorage.getItem(key)

    if (!raw) {
      return null
    }

    const parsed = storedProgressSchema.safeParse(JSON.parse(raw))

    if (!parsed.success) {
      localStorage.removeItem(key)
      return null
    }

    return parsed.data as StoredProgress
  } catch {
    try {
      localStorage.removeItem(key)
    } catch {
      // Storage unavailable: behave as if no local record exists.
    }

    return null
  }
}

export function saveLocalProgress(
  progress: StoredProgress
): boolean {
  try {
    const validated = storedProgressSchema.safeParse(progress)

    if (!validated.success) {
      return false
    }

    localStorage.setItem(
      progressStorageKey(progress.userId, progress.bookId),
      JSON.stringify(validated.data)
    )
    return true
  } catch {
    return false
  }
}

export function clearLocalProgress(userId: string, bookId: string): void {
  try {
    localStorage.removeItem(progressStorageKey(userId, bookId))
  } catch {
    // Ignore.
  }
}
