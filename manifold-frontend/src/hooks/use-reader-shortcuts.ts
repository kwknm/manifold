import * as React from "react"

import { isEditableTarget } from "@/lib/keyboard"
import type { ReaderEngine } from "@/lib/reader/types"

export function useReaderShortcuts(
  engine: ReaderEngine | null,
  enabled: boolean
) {
  React.useEffect(() => {
    if (!engine || !enabled) {
      return undefined
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) {
        return
      }

      if (event.metaKey || event.ctrlKey || event.altKey) {
        return
      }

      if (isEditableTarget(event.target)) {
        return
      }

      if (event.key === "ArrowLeft" || event.key === "PageUp") {
        event.preventDefault()
        void engine.prev()
      } else if (event.key === "ArrowRight" || event.key === "PageDown") {
        event.preventDefault()
        void engine.next()
      }
    }

    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [engine, enabled])
}
