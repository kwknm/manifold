import type { BookFormat } from "@/lib/reader/types"

export const SUPPORTED_READER_FORMATS: BookFormat[] = ["epub", "pdf", "fb2"]

export const LARGE_FILE_WARN_BYTES = 40 * 1024 * 1024
export const LARGE_FILE_WARN_BYTES_MOBILE = 25 * 1024 * 1024

export const EPUB_OPEN_TIMEOUT_MS = 60_000
export const EPUB_DISPLAY_TIMEOUT_MS = 10_000
export const PDF_OPEN_TIMEOUT_MS = 60_000
export const FB2_MAX_ARCHIVE_ENTRIES = 512
export const FB2_MAX_UNCOMPRESSED_BYTES = 64 * 1024 * 1024
export const PROGRESS_MAX_LOCATION_LENGTH = 2048
export const PROGRESS_DEBOUNCE_MS = 1500
export const PROGRESS_MIN_INTERVAL_MS = 5000
export const PROGRESS_BACKOFF_MS = [5000, 15000, 30000] as const
export const REFRESH_EXPIRY_MARGIN_MS = 60_000
export const KEEPALIVE_EXPIRY_MARGIN_MS = 30_000

export function isReaderFormatSupported(format: BookFormat | null) {
  return format !== null && SUPPORTED_READER_FORMATS.includes(format)
}
