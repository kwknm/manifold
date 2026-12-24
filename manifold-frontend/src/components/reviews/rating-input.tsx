import { RiStarFill, RiStarHalfFill, RiStarLine } from "@remixicon/react"

export function RatingInput({
  value,
  onChange,
  disabled = false,
  invalid = false,
}: {
  value: number
  onChange: (value: number) => void
  disabled?: boolean
  invalid?: boolean
}) {
  const valueLabel =
    value > 0
      ? Number.isInteger(value)
        ? String(value)
        : value.toFixed(1)
      : "Not rated"

  return (
    <div
      aria-invalid={invalid || undefined}
      aria-label="Rating"
      className="flex flex-col gap-1"
      role="group"
    >
      <div className="inline-flex items-center gap-1">
        {[1, 2, 3, 4, 5].map((star) => (
          <div className="relative size-7" key={star}>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex items-center justify-center"
            >
              {value >= star ? (
                <RiStarFill className="size-6 text-amber-500" />
              ) : value >= star - 0.5 ? (
                <RiStarHalfFill className="size-6 text-amber-500" />
              ) : (
                <RiStarLine className="size-6 text-muted-foreground" />
              )}
            </span>
            <button
              aria-label={`Rate ${star - 0.5} stars`}
              aria-pressed={value === star - 0.5}
              className="absolute inset-y-0 left-0 z-10 w-1/2 cursor-pointer disabled:cursor-not-allowed"
              disabled={disabled}
              onClick={() => onChange(star - 0.5)}
              type="button"
            />
            <button
              aria-label={`Rate ${star} stars`}
              aria-pressed={value === star}
              className="absolute inset-y-0 right-0 z-10 w-1/2 cursor-pointer disabled:cursor-not-allowed"
              disabled={disabled}
              onClick={() => onChange(star)}
              type="button"
            />
          </div>
        ))}
      </div>
      <span className="text-sm text-muted-foreground">{valueLabel}</span>
    </div>
  )
}
