import { unzip, unzipSync } from "fflate"
import type { UnzipFileInfo } from "fflate"

import {
  FB2_MAX_ARCHIVE_ENTRIES,
  FB2_MAX_UNCOMPRESSED_BYTES,
} from "@/lib/reader/config"
import { READER_MESSAGES } from "@/lib/reader/messages"

export function isZipSignature(bytes: Uint8Array) {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    (bytes[2] === 3 || bytes[2] === 5 || bytes[2] === 7)
  )
}

export function selectFb2Entry(infos: UnzipFileInfo[]): UnzipFileInfo | null {
  return (
    infos.find(
      (info) =>
        !info.name.endsWith("/") && info.name.toLowerCase().endsWith(".fb2")
    ) ?? null
  )
}

function readCentralDirectory(bytes: Uint8Array): UnzipFileInfo[] {
  const infos: UnzipFileInfo[] = []

  try {
    unzipSync(bytes, {
      filter: (info) => {
        infos.push(info)
        return false
      },
    })
  } catch {
    throw new Error(READER_MESSAGES.fb2ArchiveCorrupt)
  }

  return infos
}

export async function extractFb2FromZip(
  bytes: Uint8Array,
  signal?: AbortSignal
): Promise<Uint8Array> {
  if (signal?.aborted) {
    throw new DOMException("Aborted", "AbortError")
  }

  const infos = readCentralDirectory(bytes)

  if (infos.length > FB2_MAX_ARCHIVE_ENTRIES) {
    throw new Error(READER_MESSAGES.fb2TooManyEntries)
  }

  const selected = selectFb2Entry(infos)

  if (!selected) {
    throw new Error(READER_MESSAGES.fb2EntryMissing)
  }

  if (
    selected.originalSize <= 0 ||
    selected.originalSize > FB2_MAX_UNCOMPRESSED_BYTES
  ) {
    throw new Error(READER_MESSAGES.fb2TooLarge)
  }

  return new Promise<Uint8Array>((resolve, reject) => {
    let settled = false
    let terminate: (() => void) | null = null

    const finish = (fn: () => void) => {
      if (settled) {
        return
      }
      settled = true
      signal?.removeEventListener("abort", onAbort)
      fn()
    }

    const onAbort = () => {
      terminate?.()
      finish(() => reject(new DOMException("Aborted", "AbortError")))
    }

    signal?.addEventListener("abort", onAbort, { once: true })

    try {
      terminate = unzip(
        bytes,
        {
          filter: (info) => info.name === selected.name,
        },
        (error, data) => {
          if (error) {
            finish(() => reject(new Error(READER_MESSAGES.fb2ArchiveCorrupt)))
            return
          }

          const entry = data[selected.name]

          if (!entry) {
            finish(() => reject(new Error(READER_MESSAGES.fb2EntryMissing)))
            return
          }

          if (entry.byteLength > FB2_MAX_UNCOMPRESSED_BYTES) {
            finish(() => reject(new Error(READER_MESSAGES.fb2TooLarge)))
            return
          }

          finish(() => resolve(entry))
        }
      )
    } catch {
      finish(() => reject(new Error(READER_MESSAGES.fb2ArchiveCorrupt)))
    }
  })
}
