import type { BookFile } from "@/lib/api/types"
import { detectBookFormat } from "@/lib/book-format"
import { READER_MESSAGES } from "@/lib/reader/messages"
import type { BookFormat } from "@/lib/reader/types"

export type LoadedBookFile = {
  blob: Blob
  contentType: string
  fileName: string
  sizeBytes: number
  format: BookFormat
}

export type LoadBookFileOptions = {
  file: BookFile
  signal?: AbortSignal
  onProgress?: (loadedBytes: number, expectedTotalBytes: number | null) => void
  refreshFile?: () => Promise<BookFile>
  largeFileThresholdBytes?: number
  allowLargeFile?: boolean
}

export class LargeFileConfirmationError extends Error {
  readonly sizeBytes: number

  constructor(sizeBytes: number) {
    super("Large file confirmation required")
    this.name = "LargeFileConfirmationError"
    this.sizeBytes = sizeBytes
  }
}

const SERVER_RETRY_DELAYS_MS = [500, 1500]

function wait(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"))
      return
    }

    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort)
      resolve()
    }, ms)

    const onAbort = () => {
      clearTimeout(timer)
      reject(new DOMException("Aborted", "AbortError"))
    }

    signal?.addEventListener("abort", onAbort, { once: true })
  })
}

function isAbort(error: unknown) {
  return error instanceof DOMException && error.name === "AbortError"
}

async function fetchWithRetries(
  initialFile: BookFile,
  refreshFile: (() => Promise<BookFile>) | undefined,
  signal?: AbortSignal
) {
  let activeFile = initialFile
  let refreshedAfter403 = false
  let serverAttempt = 0

  for (;;) {
    let response: Response

    try {
      response = await fetch(activeFile.url, {
        mode: "cors",
        credentials: "omit",
        signal,
      })
    } catch (error) {
      if (signal?.aborted || isAbort(error)) {
        throw error
      }
      throw new Error(READER_MESSAGES.networkOrCors, { cause: error })
    }

    if (response.status === 403) {
      await response.body?.cancel()

      if (!refreshedAfter403 && refreshFile) {
        refreshedAfter403 = true
        try {
          activeFile = await refreshFile()
        } catch (error) {
          if (signal?.aborted || isAbort(error)) {
            throw error
          }
          throw new Error(READER_MESSAGES.presignedExpired, { cause: error })
        }
        continue
      }

      throw new Error(READER_MESSAGES.presignedExpired)
    }

    if (response.status === 404) {
      await response.body?.cancel()
      throw new Error(READER_MESSAGES.fileUnavailable)
    }

    if (response.status >= 500) {
      await response.body?.cancel()
      const delay = SERVER_RETRY_DELAYS_MS[serverAttempt]

      if (delay === undefined) {
        throw new Error(READER_MESSAGES.networkOrCors)
      }

      serverAttempt += 1
      await wait(delay, signal)
      continue
    }

    if (!response.ok) {
      await response.body?.cancel()
      throw new Error(READER_MESSAGES.networkOrCors)
    }

    return { response, activeFile }
  }
}

export async function loadBookFile(
  options: LoadBookFileOptions
): Promise<LoadedBookFile> {
  const { response, activeFile } = await fetchWithRetries(
    options.file,
    options.refreshFile,
    options.signal
  )

  const contentLength = Number(response.headers.get("Content-Length"))
  const expectedTotal =
    activeFile.sizeBytes ??
    (Number.isFinite(contentLength) && contentLength > 0
      ? contentLength
      : null)

  if (
    options.largeFileThresholdBytes !== undefined &&
    options.allowLargeFile !== true &&
    expectedTotal !== null &&
    expectedTotal > options.largeFileThresholdBytes
  ) {
    await response.body?.cancel()
    throw new LargeFileConfirmationError(expectedTotal)
  }

  const chunks: BlobPart[] = []
  let loaded = 0

  if (response.body) {
    const reader = response.body.getReader()

    try {
      for (;;) {
        const { done, value } = await reader.read()

        if (done) {
          break
        }

        if (value) {
          chunks.push(value)
          loaded += value.byteLength
          options.onProgress?.(loaded, expectedTotal)
        }
      }
    } catch (error) {
      if (options.signal?.aborted || isAbort(error)) {
        throw new DOMException("Aborted", "AbortError")
      }
      throw new Error(READER_MESSAGES.networkOrCors, { cause: error })
    } finally {
      reader.releaseLock()
    }
  } else {
    const buffer = await response.arrayBuffer()
    chunks.push(buffer)
    loaded = buffer.byteLength
    options.onProgress?.(loaded, expectedTotal)
  }

  const blob = new Blob(chunks, { type: activeFile.contentType })
  const format = detectBookFormat(activeFile.fileName, activeFile.contentType)

  if (!format) {
    throw new Error(READER_MESSAGES.unsupportedFormat)
  }

  if (expectedTotal !== null && blob.size !== expectedTotal) {
    throw new Error(READER_MESSAGES.truncatedDownload)
  }

  return {
    blob,
    contentType: activeFile.contentType,
    fileName: activeFile.fileName,
    sizeBytes: blob.size,
    format,
  }
}
