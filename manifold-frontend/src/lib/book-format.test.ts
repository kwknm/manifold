import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  apiUpload: vi.fn(() => Promise.resolve({ id: "book-1" })),
}))

vi.mock("@/lib/api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api/client")>()
  return { ...actual, apiUpload: mocks.apiUpload }
})

import { uploadBook } from "@/lib/api/books"
import {
  detectBookFormat,
  resolveBookContentType,
} from "@/lib/book-format"

const submittedFile = (callIndex = 0) => {
  const call = mocks.apiUpload.mock.calls[callIndex] as unknown as [
    string,
    FormData,
    unknown,
  ]
  return { path: call[0], file: call[1].get("File") as File, formData: call[1] }
}

describe("book-format detection", () => {
  it.each([
    ["book.epub", "application/epub+zip", "epub"],
    ["book.pdf", "application/pdf", "pdf"],
    ["book.fb2", "application/x-fictionbook+xml", "fb2"],
    ["book.fb2.zip", "application/x-fictionbook+xml", "fb2"],
    ["BOOK.EPUB", "application/octet-stream", "epub"],
    ["book.bin", "application/epub+zip; charset=binary", "epub"],
    ["book.bin", "application/pdf; charset=binary", "pdf"],
    ["book.bin", "application/x-fictionbook+xml; charset=utf-8", "fb2"],
  ])("detects %s with %s as %s", (name, type, expected) => {
    expect(detectBookFormat(name, type)).toBe(expected)
  })

  it("distinguishes .fb2.zip from other content using the extension first", () => {
    expect(detectBookFormat("book.fb2.zip", "application/zip")).toBe("fb2")
    expect(detectBookFormat("book.zip", "application/zip")).toBeNull()
  })

  it("resolves normalized upload content types", () => {
    expect(resolveBookContentType("book.fb2")).toBe("application/x-fictionbook+xml")
    expect(resolveBookContentType("book.fb2.zip")).toBe("application/x-fictionbook+xml")
    expect(resolveBookContentType("book.epub")).toBe("application/epub+zip")
    expect(resolveBookContentType("book.pdf")).toBe("application/pdf")
  })
})

describe("uploadBook MIME normalization", () => {
  beforeEach(() => {
    mocks.apiUpload.mockClear()
  })

  it.each([
    ["book.fb2", "application/octet-stream", "application/x-fictionbook+xml"],
    ["book.fb2.zip", "application/zip", "application/x-fictionbook+xml"],
    ["book.epub", "", "application/epub+zip"],
    ["book.pdf", "application/octet-stream", "application/pdf"],
  ])("normalizes %s MIME to %s", async (name, sourceType, expectedType) => {
    const file = new File([new Uint8Array([1, 2, 3])], name, { type: sourceType })
    await uploadBook(file, ["tag-1"])

    expect(mocks.apiUpload).toHaveBeenCalledTimes(1)
    const { path, file: sent, formData } = submittedFile()
    expect(path).toBe("/catalog/books")
    expect(sent).toBeInstanceOf(File)
    expect(sent.name).toBe(name)
    expect(sent.type).toBe(expectedType)
    expect(formData.get("TagIds")).toBe("tag-1")
  })
})
