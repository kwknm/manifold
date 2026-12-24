import { z } from "zod"

import { PROGRESS_MAX_LOCATION_LENGTH } from "@/lib/reader/config"
import type { ReaderLocation } from "@/lib/reader/types"
import type {
  ReadingProgressDto,
  ReadingStatus,
} from "@/lib/api/types"

export const readerLocationSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("epub"),
    cfi: z.string().min(1).max(1900),
  }),
  z.object({
    type: z.literal("pdf"),
    page: z.number().int().min(1).max(10_000_000),
  }),
  z.object({
    type: z.literal("fb2"),
    sectionIndex: z.number().int().min(0),
    scrollRatio: z.number().min(0).max(1),
  }),
])

export function serializeLocation(location: ReaderLocation): string {
  const parsed = readerLocationSchema.parse(location)
  const serialized = JSON.stringify(parsed)

  if (serialized.length > PROGRESS_MAX_LOCATION_LENGTH) {
    throw new Error("Reading location is too long.")
  }

  return serialized
}

export function decodeLocation(
  raw: string,
  expectedFormat: "epub" | "pdf" | "fb2"
): ReaderLocation | null {
  try {
    const value: unknown = JSON.parse(raw)
    const parsed = readerLocationSchema.safeParse(value)

    if (!parsed.success || parsed.data.type !== expectedFormat) {
      return null
    }

    return parsed.data
  } catch {
    return null
  }
}

export type DecodedProgress = {
  location: ReaderLocation
  percent: number
  status: ReadingStatus
}

export function decodeProgressDto(
  dto: ReadingProgressDto,
  expectedFormat: "epub" | "pdf" | "fb2"
): DecodedProgress | null {
  if (dto.locationType !== expectedFormat || dto.locationVersion !== 1) {
    return null
  }

  const location = decodeLocation(dto.location, expectedFormat)

  if (!location) {
    return null
  }

  if (
    !Number.isFinite(dto.percent) ||
    dto.percent < 0 ||
    dto.percent > 100 ||
    (dto.status !== "reading" && dto.status !== "finished")
  ) {
    return null
  }

  return {
    location,
    percent: Math.min(100, Math.max(0, dto.percent)),
    status: dto.status,
  }
}
