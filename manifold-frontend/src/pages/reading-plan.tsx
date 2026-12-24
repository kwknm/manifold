import * as React from "react"
import { Link, useNavigate, useParams } from "react-router-dom"
import { toast } from "sonner"

import { ReadingPlanForm } from "@/components/reading-plan/reading-plan-form"
import { ReadingPlanSchedule } from "@/components/reading-plan/reading-plan-schedule"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Skeleton } from "@/components/ui/skeleton"
import { useBook } from "@/hooks/use-library"
import {
  useDeleteReadingPlan,
  useReadingPlan,
  useRecalculateReadingPlan,
} from "@/hooks/use-reading-plan"
import { isApiError } from "@/lib/api/client"
import {
  formatMinutes,
  formatPercent,
  formatPlanDate,
  formatWordCount,
} from "@/lib/reading-plan-format"

export function ReadingPlanPage() {
  const { bookId = "" } = useParams()
  const navigate = useNavigate()
  const [editOpen, setEditOpen] = React.useState(false)

  const planQuery = useReadingPlan(bookId)
  const bookQuery = useBook(bookId)
  const recalc = useRecalculateReadingPlan(bookId)
  const remove = useDeleteReadingPlan(bookId)

  if (planQuery.isPending) {
    return (
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 p-4 sm:p-6">
        <Skeleton className="h-8 w-52" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (planQuery.isError) {
    const message =
      planQuery.error instanceof Error
        ? planQuery.error.message
        : "Could not load the reading plan."

    return (
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 p-4 sm:p-6">
        <Card>
          <CardHeader>
            <CardTitle>Could not load the reading plan</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <p className="w-full text-sm text-muted-foreground">{message}</p>
            <Button onClick={() => void planQuery.refetch()} variant="outline">
              Try again
            </Button>
            <Button render={<Link to={`/books/${bookId}`} />} variant="ghost">
              Back to book
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  const plan = planQuery.data ?? null

  if (!plan) {
    return (
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 p-4 sm:p-6">
        <Card>
          <CardHeader>
            <CardTitle>No active reading plan</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col items-start gap-3">
            <p className="text-sm text-muted-foreground">
              This book has no active plan, or it was closed because the book
              is finished.
            </p>
            <Button render={<Link to={`/books/${bookId}`} />} variant="outline">
              Back to book
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }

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

  const handleDelete = async () => {
    try {
      await remove.mutateAsync()
      toast.success("Reading plan deleted.")
      navigate(`/books/${bookId}`, { replace: true })
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not delete plan."
      )
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Button
            className="mb-2"
            render={<Link to={`/books/${bookId}`} />}
            size="sm"
            variant="ghost"
          >
            Back to book
          </Button>
          <h1 className="font-heading text-3xl tracking-tight">
            Reading plan
            {bookQuery.data ? ` · ${bookQuery.data.title}` : ""}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Dates and statuses use the plan time zone: {plan.timeZone}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setEditOpen(true)} variant="outline">
            Edit conditions
          </Button>
          <Button
            disabled={recalc.isPending}
            onClick={() => void handleRecalculate()}
            variant="outline"
          >
            {recalc.isPending ? "Recalculating…" : "Recalculate"}
          </Button>
          <Button
            disabled={remove.isPending}
            onClick={() => void handleDelete()}
            variant="destructive"
          >
            {remove.isPending ? "Deleting…" : "Delete plan"}
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>
            Finish by {formatPlanDate(plan.finishDate)}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4 text-sm sm:grid-cols-4">
            <div>
              <dt className="text-muted-foreground">Today</dt>
              <dd className="font-medium">{formatPlanDate(plan.today)}</dd>
              <dd className="text-xs text-muted-foreground">
                {formatMinutes(Math.ceil(plan.todayGoalWords / Math.max(1, plan.wordsPerMinute)))} goal
              </dd>
            </div>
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
              <dd className="font-medium">
                {formatPercent(plan.currentPercent)}
              </dd>
              <dd className="text-xs text-muted-foreground">
                {formatWordCount(plan.readWords)} of{" "}
                {formatWordCount(plan.wordCount)} words
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Speed</dt>
              <dd className="font-medium">
                {plan.wordsPerMinute} words/min
              </dd>
              <dd className="text-xs text-muted-foreground">
                {plan.deadline
                  ? `Deadline ${formatPlanDate(plan.deadline)}`
                  : "No deadline"}
              </dd>
            </div>
          </dl>
          {plan.wordCountIsEstimated ? (
            <p className="mt-3 text-xs text-muted-foreground">
              Book volume is approximate (estimated from page count).
            </p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Schedule by days</CardTitle>
        </CardHeader>
        <CardContent>
          <ReadingPlanSchedule days={plan.days} />
        </CardContent>
      </Card>

      <Dialog onOpenChange={setEditOpen} open={editOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Edit reading plan</DialogTitle>
            <DialogDescription>
              Past days stay in history. Today and future days are rebuilt from
              the current progress.
            </DialogDescription>
          </DialogHeader>
          <ReadingPlanForm
            bookId={bookId}
            initial={plan}
            onCancel={() => setEditOpen(false)}
            onSaved={() => setEditOpen(false)}
          />
        </DialogContent>
      </Dialog>
    </div>
  )
}
