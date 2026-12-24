import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { READER_MESSAGES } from "@/lib/reader/messages"
import type { ReaderTarget, TocItem } from "@/lib/reader/types"

function TocNode({
  item,
  depth,
  onSelect,
}: {
  item: TocItem
  depth: number
  onSelect: (target: ReaderTarget) => void
}) {
  return (
    <li>
      <button
        className="w-full rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
        style={{ paddingLeft: `${depth * 14 + 8}px` }}
        type="button"
        onClick={() => onSelect(item.target)}
      >
        {item.label || "Untitled section"}
      </button>
      {item.children.length > 0 ? (
        <ul>
          {item.children.map((child, index) => (
            <TocNode
              depth={depth + 1}
              item={child}
              key={`${child.label}-${index}`}
              onSelect={onSelect}
            />
          ))}
        </ul>
      ) : null}
    </li>
  )
}

export function ReaderToc({
  open,
  onOpenChange,
  toc,
  onSelect,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  toc: TocItem[]
  onSelect: (target: ReaderTarget) => void
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="overflow-y-auto">
        <SheetHeader>
          <SheetTitle>{READER_MESSAGES.contents}</SheetTitle>
          <SheetDescription>Table of contents</SheetDescription>
        </SheetHeader>
        {toc.length > 0 ? (
          <ul className="flex flex-col gap-0.5 px-2 pb-4">
            {toc.map((item, index) => (
              <TocNode
                depth={0}
                item={item}
                key={`${item.label}-${index}`}
                onSelect={(target) => {
                  onSelect(target)
                  onOpenChange(false)
                }}
              />
            ))}
          </ul>
        ) : (
          <p className="px-4 pb-4 text-sm text-muted-foreground">
            This book has no table of contents.
          </p>
        )}
      </SheetContent>
    </Sheet>
  )
}
