import type { Book } from "@/lib/api/types"

export type BookFormat = "epub" | "pdf" | "fb2"

export function formatAuthors(authors: string[]) {
  return authors.length > 0 ? authors.join(", ") : "Unknown author"
}

/**
 * `pageCount` is optional in the response until BE-024 lands, and the contract
 * maps "unknown" to null (D-12) — never to 0.
 */
export function formatPageCount(pageCount?: number | null) {
  return typeof pageCount === "number" && pageCount > 0
    ? `${pageCount} page${pageCount === 1 ? "" : "s"}`
    : "Page count unknown"
}

export function formatBookCount(count: number) {
  return `${count} ${count === 1 ? "book" : "books"}`
}

export function formatIsbn(book: Book) {
  return book.isbn && book.isbn.length > 0 ? book.isbn : "No ISBN"
}

export function formatFileSize(bytes: number) {
  if (bytes < 1024) {
    return `${bytes} B`
  }

  const units = ["KB", "MB", "GB"]
  let value = bytes / 1024
  let unitIndex = 0

  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024
    unitIndex += 1
  }

  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unitIndex]}`
}

export function resolveBookContentType(fileName: string): string {
  const lower = fileName.trim().toLowerCase()

  if (lower.endsWith(".fb2.zip") || lower.endsWith(".fb2")) {
    return "application/x-fictionbook+xml"
  }

  if (lower.endsWith(".epub")) {
    return "application/epub+zip"
  }

  if (lower.endsWith(".pdf")) {
    return "application/pdf"
  }

  return "application/octet-stream"
}

export function formatBookFormatLabel(
  fileName: string,
  contentType: string
): string | null {
  const format = detectBookFormat(fileName, contentType)

  if (format === "epub") {
    return "EPUB"
  }

  if (format === "pdf") {
    return "PDF"
  }

  if (format === "fb2") {
    return fileName.trim().toLowerCase().endsWith(".fb2.zip")
      ? "FB2.ZIP"
      : "FB2"
  }

  return null
}

export function detectBookFormat(
  fileName: string,
  contentType: string
): BookFormat | null {
  const lower = fileName.trim().toLowerCase()

  if (lower.endsWith(".epub")) {
    return "epub"
  }

  if (lower.endsWith(".pdf")) {
    return "pdf"
  }

  if (lower.endsWith(".fb2.zip") || lower.endsWith(".fb2")) {
    return "fb2"
  }

  const normalizedType = contentType.split(";")[0]?.trim().toLowerCase() ?? ""

  if (normalizedType === "application/epub+zip") {
    return "epub"
  }

  if (normalizedType === "application/pdf") {
    return "pdf"
  }

  if (normalizedType === "application/x-fictionbook+xml") {
    return "fb2"
  }

  return null
}
