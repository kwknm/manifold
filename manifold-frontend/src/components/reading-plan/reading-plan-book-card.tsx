import * as React from "react"
import { Link } from "react-router-dom"
import { toast } from "sonner"

import { ReadingPlanForm } from "@/components/reading-plan/reading-plan-form"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  useReadingPlan,
  useRecalculateReadingPlan,
} from "@/hooks/use-reading-plan"
import { isApiError } from "@/lib/api/client"
import {
  formatMinutes,
  formatPercent,
  formatPlanDate,
  formatPlanDayStatus,
  formatWordCount,
} from "@/lib/reading-plan-format"

export function ReadingPlanBookCard({
  bookId,
  isFinished,
}: {
  bookId: string
  isFinished: boolean
}) {
  const [formOpen, setFormOpen] = React.useState(false)
  const planQuery = useReadingPlan(bookId, !isFinished)
  const recalc = useRecalculateReadingPlan(bookId)

  if (isFinished || planQuery.isError) {
    return null
  }

  if (planQuery.isPending) {
    return null
  }

  const plan = planQuery.data ?? null

  if (!plan) {
    return (
      <>
        <Card size="sm">
          <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 text-sm text-muted-foreground">
              Build a day-by-day reading schedule for this book.
            </div>
            <Button
              className="shrink-0 self-start sm:self-auto"
              onClick={() => setFormOpen(true)}
              type="button"
            >
              Create reading plan
            </Button>
          </CardContent>
        </Card>

        <Dialog onOpenChange={setFormOpen} open={formOpen}>
          <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
            <DialogHeader>
              <DialogTitle>Reading plan</DialogTitle>
              <DialogDescription>
                Set your available time and reading speed to get a daily
                schedule.
              </DialogDescription>
            </DialogHeader>
            <ReadingPlanForm
              bookId={bookId}
              onCancel={() => setFormOpen(false)}
              onSaved={() => setFormOpen(false)}
            />
          </DialogContent>
        </Dialog>
      </>
    )
  }

  const upcomingDays = plan.days
    .filter((day) => day.date >= plan.today)
    .slice(0, 5)

  const handleRecalculate = async () => {
    try {
      await recalc.mutateAsync()
      toast.success("Reading plan recalculated.")
    } catch (error) {
      if (isApiError(error) && error.problem?.code === "BookFinished") {
        void planQuery.refetch()
        toast.error("The book is already finished.")
        return
      }
      toast.error(
        error instanceof Error ? error.message : "Could not recalculate plan."
      )
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle>Reading plan</CardTitle>
          <p className="mt-1 text-sm text-muted-foreground">
            Finish by {formatPlanDate(plan.finishDate)} · {plan.timeZone}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button render={<Link to={`/books/${bookId}/plan`} />} size="sm">
            Open plan
          </Button>
          <Button
            disabled={recalc.isPending}
            onClick={() => void handleRecalculate()}
            size="sm"
            variant="outline"
          >
            {recalc.isPending ? "Recalculating…" : "Recalculate"}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <dl className="grid gap-3 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-muted-foreground">Today’s goal</dt>
            <dd className="font-medium">
              {formatWordCount(plan.todayGoalWords)} words
            </dd>
            <dd className="text-xs text-muted-foreground">
              {formatWordCount(plan.todayRemainingWords)} remaining
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Progress</dt>
            <dd className="font-medium">{formatPercent(plan.currentPercent)}</dd>
            <dd className="text-xs text-muted-foreground">
              {formatWordCount(plan.readWords)} of{" "}
              {formatWordCount(plan.wordCount)} words
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Book volume</dt>
            <dd className="font-medium">
              {formatWordCount(plan.wordCount)} words
              {plan.wordCountIsEstimated ? " (approximate)" : ""}
            </dd>
          </div>
        </dl>

        {upcomingDays.length > 0 ? (
          <div>
            <h3 className="mb-2 text-sm font-medium text-muted-foreground">
              Next days
            </h3>
            <div className="flex flex-col gap-1.5">
              {upcomingDays.map((day) => (
                <div
                  className="flex items-center justify-between gap-3 rounded-md border px-3 py-1.5 text-sm"
                  key={day.date}
                >
                  <span>{formatPlanDate(day.date)}</span>
                  <span className="text-muted-foreground">
                    {formatMinutes(day.plannedMinutes)} ·{" "}
                    {formatWordCount(day.plannedWords)} words
                  </span>
                  <Badge variant={day.status === "today" ? "default" : "secondary"}>
                    {formatPlanDayStatus(day.status)}
                  </Badge>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}
