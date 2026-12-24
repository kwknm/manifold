import { Link } from "react-router-dom"

import { BookCover } from "@/components/book-cover"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { Skeleton } from "@/components/ui/skeleton"
import { useTodayReadingPlans } from "@/hooks/use-reading-plan"
import { formatAuthors } from "@/lib/book-format"
import {
  formatMinutes,
  formatPlanDate,
  formatWordCount,
  todayGoalProgressPercent,
} from "@/lib/reading-plan-format"

export function TodayReadingPlansWidget() {
  const query = useTodayReadingPlans()

  if (query.isPending) {
    return (
      <section
        aria-busy="true"
        aria-label="Today"
        className="flex flex-col gap-3"
      >
        <Skeleton className="h-7 w-28" />
        <Skeleton className="h-28 w-full rounded-xl" />
        <div className="grid gap-4 md:grid-cols-2">
          <Skeleton className="h-44 w-full rounded-xl" />
          <Skeleton className="h-44 w-full rounded-xl" />
        </div>
      </section>
    )
  }

  if (query.isError) {
    const message =
      query.error instanceof Error ? query.error.message : "Unknown error."

    return (
      <section aria-label="Today" className="flex flex-col gap-3">
        <h2 className="font-heading text-xl tracking-tight">Today</h2>
        <Alert variant="destructive">
          <AlertTitle>Could not load today's reading plans</AlertTitle>
          <AlertDescription>
            <p>{message}</p>
            <Button
              className="mt-3"
              size="sm"
              variant="outline"
              onClick={() => void query.refetch()}
            >
              Try again
            </Button>
          </AlertDescription>
        </Alert>
      </section>
    )
  }

  const data = query.data

  if (data.items.length === 0) {
    return null
  }

  const distinctTodays = new Set(data.items.map((item) => item.today))

  return (
    <section aria-label="Today" className="flex flex-col gap-3">
      <h2 className="font-heading text-xl tracking-tight">Today</h2>

      <Card>
        <CardContent className="flex flex-col gap-3">
          {data.todayGoalWords > 0 ? (
            <>
              <div>
                <p className="text-lg font-medium">
                  {formatWordCount(data.todayRemainingWords)} words left
                </p>
                <p className="text-sm text-muted-foreground">
                  of {formatWordCount(data.todayGoalWords)} words planned today ·{" "}
                  {formatMinutes(data.todayRemainingMinutes)} remaining
                </p>
              </div>
              <Progress
                aria-label="Today's overall reading goal"
                value={todayGoalProgressPercent(
                  data.todayGoalWords,
                  data.todayRemainingWords
                )}
              />
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              No reading scheduled for today
            </p>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        {data.items.map((item) => (
          <Card key={item.planId}>
            <CardContent className="flex flex-col gap-3">
              <div className="flex items-start gap-3">
                <BookCover
                  className="h-20 w-14 shrink-0 overflow-hidden rounded"
                  src={item.coverUrl}
                />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="font-medium">{item.title}</span>
                  <span className="text-xs text-muted-foreground">
                    {formatAuthors(item.authors)}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    Finish by {formatPlanDate(item.finishDate)}
                  </span>
                  {distinctTodays.size > 1 ? (
                    <span className="text-xs text-muted-foreground">
                      {formatPlanDate(item.today)} · {item.timeZone}
                    </span>
                  ) : null}
                </div>
              </div>

              {item.todayGoalWords > 0 ? (
                <div className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-xs text-muted-foreground">
                      Today’s goal
                    </span>
                    <span className="text-sm font-medium">
                      {formatWordCount(item.todayGoalWords)} words
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    {item.todayRemainingWords === 0 ? (
                      <>
                        <span>0 words</span>
                        <Badge>Done</Badge>
                      </>
                    ) : (
                      <span>
                        {formatWordCount(item.todayRemainingWords)} words ·{" "}
                        {formatMinutes(item.todayRemainingMinutes)} remaining
                      </span>
                    )}
                  </div>
                  <Progress
                    aria-label={`Today's goal for ${item.title}`}
                    value={todayGoalProgressPercent(
                      item.todayGoalWords,
                      item.todayRemainingWords
                    )}
                  />
                  {item.todayRemainingWords > item.todayGoalWords ? (
                    <span className="text-xs text-muted-foreground">
                      Includes overdue words
                    </span>
                  ) : null}
                </div>
              ) : item.startDate > item.today ? (
                <div className="flex flex-col items-start gap-1">
                  <Badge variant="secondary">
                    Starts {formatPlanDate(item.startDate)}
                  </Badge>
                </div>
              ) : (
                <div className="flex flex-col items-start gap-1">
                  <Badge variant="secondary">Rest day</Badge>
                  <span className="text-xs text-muted-foreground">
                    No reading planned today
                  </span>
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <Button
                  render={<Link to={`/books/${item.bookId}/read`} />}
                  size="sm"
                >
                  Read
                </Button>
                <Button
                  render={<Link to={`/books/${item.bookId}/plan`} />}
                  size="sm"
                  variant="outline"
                >
                  Open plan
                </Button>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </section>
  )
}
