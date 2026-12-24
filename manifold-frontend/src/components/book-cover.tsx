import * as React from "react"
import { RiBookOpenLine } from "@remixicon/react"

import { cn } from "@/lib/utils"

/**
 * The API normally returns a raster cover or a generated placeholder (D-07), but
 * a missing or broken image must not leave a hole in the grid.
 */
export function BookCover({
  src,
  className,
}: {
  src?: string | null
  className?: string
}) {
  const [hasFailed, setHasFailed] = React.useState(false)

  if (!src || hasFailed) {
    return (
      <div
        className={cn(
          "flex items-center justify-center bg-muted text-muted-foreground",
          className
        )}
      >
        <RiBookOpenLine aria-hidden className="size-6" />
      </div>
    )
  }

  return (
    <img
      alt=""
      className={cn("object-cover", className)}
      src={src}
      onError={() => setHasFailed(true)}
    />
  )
}
