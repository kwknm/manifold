import { RiStarFill, RiStarHalfFill, RiStarLine } from "@remixicon/react"

export function StarRating({ rating }: { rating: number }) {
  const label = Number.isInteger(rating) ? String(rating) : rating.toFixed(1)

  return (
    <div className="inline-flex items-center gap-1.5">
      <span
        aria-label={`Rating: ${rating} out of 5 stars`}
        className="inline-flex items-center"
        role="img"
      >
        {[1, 2, 3, 4, 5].map((star) => {
          if (rating >= star) {
            return (
              <RiStarFill
                aria-hidden="true"
                className="size-4 text-amber-500"
                key={star}
              />
            )
          }

          if (rating >= star - 0.5) {
            return (
              <RiStarHalfFill
                aria-hidden="true"
                className="size-4 text-amber-500"
                key={star}
              />
            )
          }

          return (
            <RiStarLine
              aria-hidden="true"
              className="size-4 text-muted-foreground"
              key={star}
            />
          )
        })}
      </span>
      <span className="text-sm font-medium">{label}</span>
    </div>
  )
}
