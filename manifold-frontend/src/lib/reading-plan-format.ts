const PLAN_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

/**
 * Plan dates are calendar dates (DateOnly) tied to the plan's time zone.
 * They are formatted from UTC midnight so a browser in another zone never
 * shifts the displayed day.
 */
export function planDateToUtcDate(value: string): Date {
  const match = PLAN_DATE_PATTERN.exec(value)
  if (!match) {
    const parsed = new Date(value)
    return Number.isNaN(parsed.getTime()) ? new Date(Date.UTC(1970, 0, 1)) : parsed
  }

  return new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12)
  )
}

export function formatPlanDate(value: string, locale?: string): string {
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(planDateToUtcDate(value))
}

export function formatPlanDayStatus(status: string): string {
  switch (status) {
    case "done":
      return "Done"
    case "overdue":
      return "Overdue"
    case "today":
      return "Today"
    case "upcoming":
      return "Upcoming"
    default:
      return status
  }
}

export function formatWordCount(value: number | null | undefined): string {
  if (value === null || value === undefined) {
    return "—"
  }
  return new Intl.NumberFormat().format(value)
}

export function formatMinutes(value: number): string {
  return `${new Intl.NumberFormat().format(value)} min`
}

export function formatPercent(value: number): string {
  return `${new Intl.NumberFormat(undefined, {
    maximumFractionDigits: 2,
  }).format(value)}%`
}

export function localDateInTimeZone(
  timeZone: string,
  now: Date = new Date()
): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(now)

    const year = parts.find((part) => part.type === "year")?.value
    const month = parts.find((part) => part.type === "month")?.value
    const day = parts.find((part) => part.type === "day")?.value

    if (year && month && day) {
      return `${year}-${month}-${day}`
    }
  } catch {
    // Fall through to UTC.
  }

  return now.toISOString().slice(0, 10)
}

export function todayGoalProgressPercent(
  goalWords: number,
  remainingWords: number
): number {
  if (goalWords <= 0) {
    return 0
  }

  return Math.round(
    Math.min(1, Math.max(0, (goalWords - remainingWords) / goalWords)) * 100
  )
}

export function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
  } catch {
    return "UTC"
  }
}

export const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
