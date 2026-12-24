import { describe, expect, it } from "vitest"

import { decodeLocation } from "@/lib/reader/location-codec"
import {
  ANNOTATION_TEXT_MAX_LENGTH,
  decodeNoteLocation,
  formatAnnotationPosition,
  serializeNoteLocation,
  sortAnnotationsInBookOrder,
} from "@/lib/reader/annotation-location"

describe("annotation-location", () => {
  it("round-trips note locations for all formats", () => {
    const epub = { type: "epub" as const, cfi: "epubcfi(/6/2!/4/2)" }
    const pdf = { type: "pdf" as const, page: 3, start: 10, end: 20 }
    const fb2 = {
      type: "fb2" as const,
      sectionIndex: 1,
      scrollRatio: 0.25,
      start: 4,
      end: 12,
    }

    for (const location of [epub, pdf, fb2]) {
      const serialized = serializeNoteLocation(location)
      expect(decodeNoteLocation(serialized, location.type)).toEqual(location)
    }
  })

  it("rejects mismatched, malformed, empty or inverted anchors", () => {
    expect(
      decodeNoteLocation(
        serializeNoteLocation({ type: "epub", cfi: "epubcfi(/6/2!/4/2)" }),
        "pdf"
      )
    ).toBeNull()
    expect(decodeNoteLocation("not json", "epub")).toBeNull()
    expect(
      decodeNoteLocation(JSON.stringify({ type: "epub", cfi: "" }), "epub")
    ).toBeNull()
    expect(
      decodeNoteLocation(
        JSON.stringify({ type: "pdf", page: 1, start: 4, end: 4 }),
        "pdf"
      )
    ).toBeNull()
    expect(
      decodeNoteLocation(
        JSON.stringify({
          type: "fb2",
          sectionIndex: 0,
          scrollRatio: 0.5,
          start: 5,
          end: 2,
        }),
        "fb2"
      )
    ).toBeNull()
  })

  it("rejects CFI over 1900 characters when serializing", () => {
    expect(() =>
      serializeNoteLocation({
        type: "epub",
        cfi: `epubcfi(${"x".repeat(1901)})`,
      })
    ).toThrow()
  })

  it("keeps note locations compatible with the progress codec", () => {
    const epubMedia = serializeNoteLocation({
      type: "epub",
      cfi: "epubcfi(/6/2!/4/2)",
    })
    expect(decodeLocation(epubMedia, "epub")).toEqual({
      type: "epub",
      cfi: "epubcfi(/6/2!/4/2)",
    })

    const pdf = serializeNoteLocation({
      type: "pdf",
      page: 3,
      start: 1,
      end: 9,
    })
    expect(decodeLocation(pdf, "pdf")).toEqual({ type: "pdf", page: 3 })

    const fb2 = serializeNoteLocation({
      type: "fb2",
      sectionIndex: 1,
      scrollRatio: 0.25,
      start: 1,
      end: 9,
    })
    expect(decodeLocation(fb2, "fb2")).toEqual({
      type: "fb2",
      sectionIndex: 1,
      scrollRatio: 0.25,
    })
  })

  it("sorts EPUB CFIs numerically and does not mutate input", () => {
    const items = [
      { id: "a", location: JSON.stringify({ type: "epub", cfi: "epubcfi(/6/10!/4/2)" }) },
      { id: "b", location: JSON.stringify({ type: "epub", cfi: "epubcfi(/6/4!/4/2)" }) },
    ]
    const original = [...items]
    const sorted = sortAnnotationsInBookOrder(
      items,
      (item) => item.location,
      (item) => item.id,
      "epub"
    )
    expect(sorted.map((item) => item.id)).toEqual(["b", "a"])
    expect(items).toEqual(original)
  })

  it("sorts PDF and FB2 positions with id tie-break", () => {
    const pdfItems = [
      {
        id: "z",
        location: JSON.stringify({ type: "pdf", page: 2, start: 5, end: 7 }),
      },
      {
        id: "b",
        location: JSON.stringify({ type: "pdf", page: 2, start: 1, end: 4 }),
      },
      {
        id: "a",
        location: JSON.stringify({ type: "pdf", page: 2, start: 1, end: 4 }),
      },
      { id: "early", location: JSON.stringify({ type: "pdf", page: 1 }) },
    ]
    const sortedPdf = sortAnnotationsInBookOrder(
      pdfItems,
      (item) => item.location,
      (item) => item.id,
      "pdf"
    )
    expect(sortedPdf.map((item) => item.id)).toEqual(["early", "a", "b", "z"])

    const fb2Items = [
      {
        id: "b",
        location: JSON.stringify({
          type: "fb2",
          sectionIndex: 1,
          scrollRatio: 0.2,
          start: 5,
          end: 9,
        }),
      },
      {
        id: "a",
        location: JSON.stringify({
          type: "fb2",
          sectionIndex: 1,
          scrollRatio: 0.2,
          start: 1,
          end: 3,
        }),
      },
      {
        id: "c",
        location: JSON.stringify({
          type: "fb2",
          sectionIndex: 0,
          scrollRatio: 0.9,
          start: 0,
          end: 2,
        }),
      },
    ]
    const sortedFb2 = sortAnnotationsInBookOrder(
      fb2Items,
      (item) => item.location,
      (item) => item.id,
      "fb2"
    )
    expect(sortedFb2.map((item) => item.id)).toEqual(["c", "a", "b"])
  })

  it("formats positions per format", () => {
    expect(
      formatAnnotationPosition(
        JSON.stringify({ type: "pdf", page: 3 }),
        "pdf"
      )
    ).toBe("Page 3")
    expect(
      formatAnnotationPosition(
        JSON.stringify({
          type: "fb2",
          sectionIndex: 1,
          scrollRatio: 0.2,
        }),
        "fb2"
      )
    ).toBe("Section 2")
    expect(
      formatAnnotationPosition(
        JSON.stringify({ type: "epub", cfi: "epubcfi(/6/2!/4/2)" }),
        "epub"
      )
    ).toBe("EPUB position")
    expect(formatAnnotationPosition("{}", "pdf")).toBe("Saved position")
  })

  it("exports the annotation text limit", () => {
    expect(ANNOTATION_TEXT_MAX_LENGTH).toBe(4000)
  })
})
