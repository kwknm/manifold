import { EpubEngine } from "@/lib/reader/epub-engine"
import { Fb2Engine } from "@/lib/reader/fb2/fb2-engine"
import { PdfEngine } from "@/lib/reader/pdf-engine"
import type { BookFormat, ReaderEngine } from "@/lib/reader/types"

export type CreateReaderEngineOptions = {
  blob: Blob
  fallbackTitle?: string
  onEscape?: () => void
  onOpenNote?: (text: string) => void
}

export function createReaderEngine(
  format: BookFormat,
  options: CreateReaderEngineOptions
): ReaderEngine {
  switch (format) {
    case "epub":
      return new EpubEngine({
        blob: options.blob,
        onEscape: options.onEscape,
      })
    case "pdf":
      return new PdfEngine({ blob: options.blob })
    case "fb2":
      return new Fb2Engine({
        blob: options.blob,
        fallbackTitle: options.fallbackTitle,
        onEscape: options.onEscape,
        onOpenNote: options.onOpenNote,
      })
    default: {
      const exhaustive: never = format
      throw new Error(`Unsupported book format: ${String(exhaustive)}`)
    }
  }
}
