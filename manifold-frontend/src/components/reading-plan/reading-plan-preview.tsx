import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { ReadingPlanSchedule } from "@/components/reading-plan/reading-plan-schedule"
import {
  formatMinutes,
  formatPlanDate,
  formatWordCount,
} from "@/lib/reading-plan-format"
import type { ReadingPlanPreview } from "@/lib/api/types"

export function ReadingPlanPreviewResult({
  preview,
  timeZone,
}: {
  preview: ReadingPlanPreview
  timeZone: string
}) {
  if (!preview.feasible) {
    const reasonText =
      preview.reason === "horizon"
        ? "The reading plan does not fit within the 365-day horizon."
        : "The reading plan cannot be completed by the deadline."

    return (
      <div className="flex flex-col gap-4">
        <Alert variant="destructive">
          <AlertTitle>{reasonText}</AlertTitle>
          <AlertDescription className="flex flex-col gap-1">
            <span>
              Shortfall: {formatMinutes(preview.shortfallMinutes ?? 0)}
            </span>
            {preview.suggestedExtraMinutesPerDay !== null &&
            preview.suggestedExtraMinutesPerDay !== undefined ? (
              <span>
                Add about {preview.suggestedExtraMinutesPerDay} minutes per
                active day to fix it at current conditions.
              </span>
            ) : (
              <span>
                Even 720 minutes per day are not enough. Extend the deadline or
                horizon.
              </span>
            )}
            {preview.projectedFinishDate ? (
              <span>
                With current conditions the book ends on{" "}
                {formatPlanDate(preview.projectedFinishDate)}.
              </span>
            ) : null}
            {preview.warnings.map((warning) => (
              <span key={warning}>{warning}</span>
            ))}
          </AlertDescription>
        </Alert>

        {preview.days.length > 0 ? (
          <Card>
            <CardHeader>
              <CardTitle>Days until the limit</CardTitle>
            </CardHeader>
            <CardContent>
              <ReadingPlanSchedule days={preview.days} />
            </CardContent>
          </Card>
        ) : null}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardContent className="flex flex-wrap gap-x-8 gap-y-2 pt-6 text-sm">
          <div>
            <span className="text-muted-foreground">Finish date: </span>
            <span className="font-medium">
              {preview.finishDate
                ? formatPlanDate(preview.finishDate)
                : "—"}
            </span>
          </div>
          <div>
            <span className="text-muted-foreground">Total reading: </span>
            <span className="font-medium">
              {formatMinutes(preview.totalMinutes)}
            </span>
          </div>
          <div>
            <span className="text-muted-foreground">Words: </span>
            <span className="font-medium">
              {formatWordCount(preview.totalWords)}
            </span>
          </div>
          <div className="text-muted-foreground">Time zone: {timeZone}</div>
        </CardContent>
      </Card>

      <ReadingPlanSchedule days={preview.days} />
    </div>
  )
}
