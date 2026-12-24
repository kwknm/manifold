import { EpubCFI } from "epubjs"
import { z } from "zod"

import { PROGRESS_MAX_LOCATION_LENGTH } from "@/lib/reader/config"
import { decodeLocation } from "@/lib/reader/location-codec"
import type { BookFormat, ReaderLocation } from "@/lib/reader/types"

export const ANNOTATION_TEXT_MAX_LENGTH = 4000

const epubNoteLocationSchema = z.object({
  type: z.literal("epub"),
  cfi: z.string().min(1).max(1900),
})

const pdfNoteLocationSchema = z
  .object({
    type: z.literal("pdf"),
    page: z.number().int().min(1).max(10_000_000),
    start: z.number().int().min(0),
    end: z.number().int().min(0),
  })
  .refine((value) => value.end > value.start)

const fb2NoteLocationSchema = z
  .object({
    type: z.literal("fb2"),
    sectionIndex: z.number().int().min(0),
    scrollRatio: z.number().min(0).max(1),
    start: z.number().int().min(0),
    end: z.number().int().min(0),
  })
  .refine((value) => value.end > value.start)

export const noteLocationSchema = z.discriminatedUnion("type", [
  epubNoteLocationSchema,
  pdfNoteLocationSchema,
  fb2NoteLocationSchema,
])

export type NoteAnchorLocation = z.infer<typeof noteLocationSchema>

export function serializeNoteLocation(location: NoteAnchorLocation): string {
  const parsed = noteLocationSchema.parse(location)
  const serialized = JSON.stringify(parsed)

  if (serialized.length > PROGRESS_MAX_LOCATION_LENGTH) {
    throw new Error("Note location is too long.")
  }

  return serialized
}

export function decodeNoteLocation(
  raw: string,
  expectedType: BookFormat
): NoteAnchorLocation | null {
  try {
    const value: unknown = JSON.parse(raw)
    const parsed = noteLocationSchema.safeParse(value)

    if (!parsed.success || parsed.data.type !== expectedType) {
      return null
    }

    return parsed.data
  } catch {
    return null
  }
}

export function decodeBookmarkLocation(
  raw: string,
  expectedType: BookFormat
): ReaderLocation | null {
  return decodeLocation(raw, expectedType)
}

export function formatAnnotationPosition(
  locationJson: string,
  format: BookFormat
): string {
  if (format === "pdf") {
    const location = decodeLocation(locationJson, "pdf")
    return location?.type === "pdf" ? `Page ${location.page}` : "Saved position"
  }

  if (format === "fb2") {
    const location = decodeLocation(locationJson, "fb2")
    return location?.type === "fb2"
      ? `Section ${location.sectionIndex + 1}`
      : "Saved position"
  }

  return "EPUB position"
}

type SortablePosition = ReaderLocation | NoteAnchorLocation

function parseSortablePosition(
  locationJson: string,
  format: BookFormat
): SortablePosition | null {
  if (format === "epub") {
    return decodeLocation(locationJson, "epub")
  }

  return (
    decodeNoteLocation(locationJson, format) ?? decodeLocation(locationJson, format)
  )
}

export function sortAnnotationsInBookOrder<T>(
  items: readonly T[],
  getLocationJson: (item: T) => string,
  getId: (item: T) => string,
  format: BookFormat
): T[] {
  const cfiComparer = format === "epub" ? new EpubCFI() : null
  const prepared = items.map((item) => ({
    item,
    location: parseSortablePosition(getLocationJson(item), format),
  }))

  prepared.sort((left, right) => {
    const a = left.location
    const b = right.location

    if (a && b && a.type === b.type) {
      if (format === "epub" && a.type === "epub" && b.type === "epub") {
        let comparison: number
        try {
          comparison = cfiComparer?.compare(a.cfi, b.cfi) ?? 0
        } catch {
          comparison = 0
        }
        if (comparison !== 0) {
          return comparison < 0 ? -1 : 1
        }
      } else if (a.type === "pdf" && b.type === "pdf") {
        if (a.page !== b.page) {
          return a.page - b.page
        }
        if ("start" in a && "start" in b && a.start !== b.start) {
          return a.start - b.start
        }
      } else if (a.type === "fb2" && b.type === "fb2") {
        if (a.sectionIndex !== b.sectionIndex) {
          return a.sectionIndex - b.sectionIndex
        }
        if ("start" in a && "start" in b && a.start !== b.start) {
          return a.start - b.start
        }
        if (a.scrollRatio !== b.scrollRatio) {
          return a.scrollRatio - b.scrollRatio
        }
      }
    }

    return getId(left.item).localeCompare(getId(right.item))
  })

  return prepared.map((entry) => entry.item)
}
