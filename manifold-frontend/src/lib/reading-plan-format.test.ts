import { describe, expect, it } from "vitest"

import {
  formatPlanDate,
  formatPlanDayStatus,
  localDateInTimeZone,
  planDateToUtcDate,
  todayGoalProgressPercent,
} from "@/lib/reading-plan-format"

describe("reading plan date formatting", () => {
  it("formats calendar dates without shifting them to the local time zone", () => {
    expect(formatPlanDate("2026-12-23", "en-US")).toBe("Dec 23, 2026")
    expect(formatPlanDate("2027-01-01", "en-US")).toBe("Jan 1, 2027")
    expect(planDateToUtcDate("2026-12-23").toISOString()).toContain(
      "2026-12-23T12:00:00.000Z"
    )
  })

  it("computes today in the requested time zone", () => {
    const instant = new Date("2026-12-23T22:30:00.000Z")
    expect(localDateInTimeZone("UTC", instant)).toBe("2026-12-23")
    expect(localDateInTimeZone("Europe/Moscow", instant)).toBe("2026-12-24")
    expect(localDateInTimeZone("America/New_York", instant)).toBe(
      "2026-12-23"
    )
  })

  it("labels day statuses", () => {
    expect(formatPlanDayStatus("done")).toBe("Done")
    expect(formatPlanDayStatus("overdue")).toBe("Overdue")
    expect(formatPlanDayStatus("today")).toBe("Today")
    expect(formatPlanDayStatus("upcoming")).toBe("Upcoming")
  })
})

describe("todayGoalProgressPercent", () => {
  it("computes progress of today's goal", () => {
    expect(todayGoalProgressPercent(1000, 1000)).toBe(0)
    expect(todayGoalProgressPercent(1000, 400)).toBe(60)
    expect(todayGoalProgressPercent(1000, 0)).toBe(100)
  })

  it("clamps overdue debt and handles a zero goal", () => {
    expect(todayGoalProgressPercent(1000, 1700)).toBe(0)
    expect(todayGoalProgressPercent(0, 0)).toBe(0)
  })
})
