import * as React from "react"

import { Badge } from "@/components/ui/badge"
import {
  formatMinutes,
  formatPercent,
  formatPlanDate,
  formatPlanDayStatus,
  formatWordCount,
  planDateToUtcDate,
} from "@/lib/reading-plan-format"
import type {
  ReadingPlanDayStatus,
  ReadingPlanPreviewDay,
} from "@/lib/api/types"

type ScheduleDay = Omit<ReadingPlanPreviewDay, "status"> & {
  status: ReadingPlanDayStatus
  remainingWords?: number | null
}

type WeekGroup = {
  key: string
  label: string
  days: ScheduleDay[]
}

function statusClass(status: ReadingPlanDayStatus): string {
  switch (status) {
    case "done":
      return "border-transparent bg-emerald-600 text-white"
    case "overdue":
      return "border-transparent bg-destructive text-white"
    case "today":
      return "border-transparent bg-primary text-primary-foreground"
    default:
      return ""
  }
}

function groupByWeek(days: ScheduleDay[]): WeekGroup[] {
  const groups = new Map<string, ScheduleDay[]>()

  for (const day of days) {
    const date = planDateToUtcDate(day.date)
    const dayOfWeek = date.getUTCDay()
    const offset = (dayOfWeek + 6) % 7
    const monday = new Date(date)
    monday.setUTCDate(monday.getUTCDate() - offset)
    const key = monday.toISOString().slice(0, 10)
    const list = groups.get(key) ?? []
    list.push(day)
    groups.set(key, list)
  }

  return Array.from(groups.entries()).map(([key, groupDays]) => {
    const first = groupDays[0]
    const last = groupDays[groupDays.length - 1]
    const label =
      first.date === last.date
        ? formatPlanDate(first.date)
        : `${formatPlanDate(first.date)} – ${formatPlanDate(last.date)}`
    return { key, label, days: groupDays }
  })
}

export function ReadingPlanSchedule({
  days,
  compact = false,
}: {
  days: ScheduleDay[]
  compact?: boolean
}) {
  const weeks = React.useMemo(() => groupByWeek(days), [days])

  return (
    <div className="flex flex-col gap-4">
      {weeks.map((week) => (
        <div className="flex flex-col gap-2" key={week.key}>
          <h3 className="text-sm font-medium text-muted-foreground">
            {week.label}
          </h3>

          <div className="hidden overflow-hidden rounded-md border sm:block">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Date</th>
                  <th className="px-3 py-2 font-medium">Minutes</th>
                  <th className="px-3 py-2 font-medium">Words</th>
                  <th className="px-3 py-2 font-medium">Progress</th>
                  {compact ? null : (
                    <th className="px-3 py-2 font-medium">Status</th>
                  )}
                </tr>
              </thead>
              <tbody>
                {week.days.map((day) => (
                  <tr className="border-t" key={day.date}>
                    <td className="px-3 py-2">{formatPlanDate(day.date)}</td>
                    <td className="px-3 py-2">{day.plannedMinutes}</td>
                    <td className="px-3 py-2">
                      {formatWordCount(day.plannedWords)}
                    </td>
                    <td className="px-3 py-2">
                      {formatPercent(day.fromPercent)} –{" "}
                      {formatPercent(day.toPercent)}
                    </td>
                    {compact ? null : (
                      <td className="px-3 py-2">
                        <Badge className={statusClass(day.status)}>
                          {formatPlanDayStatus(day.status)}
                        </Badge>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-col gap-2 sm:hidden">
            {week.days.map((day) => (
              <div
                className="flex items-center justify-between gap-3 rounded-md border px-3 py-2 text-sm"
                key={day.date}
              >
                <div className="flex flex-col">
                  <span className="font-medium">
                    {formatPlanDate(day.date)}
                  </span>
                  <span className="text-muted-foreground">
                    {formatMinutes(day.plannedMinutes)} ·{" "}
                    {formatWordCount(day.plannedWords)} words
                  </span>
                </div>
                {compact ? null : (
                  <Badge className={statusClass(day.status)}>
                    {formatPlanDayStatus(day.status)}
                  </Badge>
                )}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
