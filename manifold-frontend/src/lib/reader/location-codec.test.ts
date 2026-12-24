import { describe, expect, it } from "vitest"

import {
  decodeLocation,
  decodeProgressDto,
  serializeLocation,
} from "@/lib/reader/location-codec"
import type { ReadingProgressDto } from "@/lib/api/types"
import type { ReaderLocation } from "@/lib/reader/types"

const dto = (overrides: Partial<ReadingProgressDto> = {}): ReadingProgressDto => ({
  locationType: "epub",
  locationVersion: 1,
  location: JSON.stringify({ type: "epub", cfi: "epubcfi(/6/2!/4/2)" }),
  percent: 42.5,
  status: "reading",
  updatedAt: "2026-12-23T12:00:00+00:00",
  ...overrides,
})

describe("location-codec", () => {
  it.each<ReaderLocation>([
    { type: "epub", cfi: "epubcfi(/6/2!/4/2)" },
    { type: "pdf", page: 7 },
    { type: "fb2", sectionIndex: 2, scrollRatio: 0.5 },
  ])("round-trips %o", (location) => {
    const raw = serializeLocation(location)
    expect(decodeLocation(raw, location.type)).toEqual(location)
    const decoded = decodeProgressDto(
      dto({ locationType: location.type, location: raw, percent: 10 }),
      location.type
    )
    expect(decoded?.location).toEqual(location)
  })

  it("rejects a mismatched locationType", () => {
    expect(
      decodeProgressDto(dto({ locationType: "pdf", location: JSON.stringify({ type: "pdf", page: 1 }) }), "epub")
    ).toBeNull()
  })

  it("rejects mismatched inner type as well", () => {
    expect(decodeLocation(JSON.stringify({ type: "pdf", page: 1 }), "epub")).toBeNull()
  })

  it.each([
    ["broken json", "{not-json"],
    ["empty", ""],
    ["unknown version", dto({ locationVersion: 2 })],
    ["percent too high", dto({ percent: 150 })],
    ["page zero", dto({ locationType: "pdf", location: JSON.stringify({ type: "pdf", page: 0 }) })],
    ["ratio too high", dto({ locationType: "fb2", location: JSON.stringify({ type: "fb2", sectionIndex: 0, scrollRatio: 1.5 }) })],
    ["location too long", dto({ location: JSON.stringify({ type: "epub", cfi: "x".repeat(2040) }) })],
  ])("rejects %s safely", (_name, value) => {
    if (typeof value === "string") {
      expect(decodeLocation(value, "epub")).toBeNull()
      return
    }
    expect(decodeProgressDto(value as ReadingProgressDto, (value as ReadingProgressDto).locationType === "pdf" ? "pdf" : (value as ReadingProgressDto).locationType === "fb2" ? "fb2" : "epub")).toBeNull()
  })

  it("refuses to serialize out-of-range values", () => {
    expect(() => serializeLocation({ type: "pdf", page: 0 })).toThrow()
    expect(() => serializeLocation({ type: "epub", cfi: "x".repeat(1901) })).toThrow()
  })
})
