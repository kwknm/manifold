import * as React from "react"
import { createPortal } from "react-dom"

import { Button } from "@/components/ui/button"
import type { ReaderTextSelection } from "@/lib/reader/types"

export type ReaderSelectionPopoverProps = {
  selection: ReaderTextSelection
  onHighlight: () => void
  onAddNote: () => void
  onClose: () => void
  isPending: boolean
}

export function ReaderSelectionPopover({
  selection,
  onHighlight,
  onAddNote,
  onClose,
  isPending,
}: ReaderSelectionPopoverProps) {
  const popoverRef = React.useRef<HTMLDivElement | null>(null)

  React.useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      if (
        popoverRef.current &&
        !popoverRef.current.contains(event.target as Node)
      ) {
        onClose()
      }
    }

    document.addEventListener("pointerdown", handlePointerDown)
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown)
    }
  }, [onClose])

  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault()
        onClose()
      }
    }

    document.addEventListener("keydown", handleKeyDown)
    return () => {
      document.removeEventListener("keydown", handleKeyDown)
    }
  }, [onClose])

  const width = 224
  const left = Math.min(
    Math.max(8, selection.rect.left + selection.rect.width / 2 - width / 2),
    Math.max(8, window.innerWidth - width - 8)
  )
  const top =
    selection.rect.top >= 64
      ? Math.max(8, selection.rect.top - 48)
      : Math.min(
          Math.max(8, window.innerHeight - 56),
          selection.rect.bottom + 8
        )

  return createPortal(
    <div
      aria-label="Selection actions"
      className="fixed z-50 flex items-center gap-1 rounded-md border bg-popover p-1.5 text-popover-foreground shadow-lg"
      onMouseDown={(event) => event.preventDefault()}
      onPointerDown={(event) => event.preventDefault()}
      ref={popoverRef}
      role="toolbar"
      style={{ left, top }}
    >
      <Button
        disabled={isPending}
        onClick={onHighlight}
        size="sm"
        variant="ghost"
      >
        Highlight
      </Button>
      <Button disabled={isPending} onClick={onAddNote} size="sm">
        Add note
      </Button>
    </div>,
    document.body
  )
}
