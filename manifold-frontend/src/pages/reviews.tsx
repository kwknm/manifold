import { Link, useSearchParams } from "react-router-dom"
import { RiArrowLeftSLine, RiArrowRightSLine } from "@remixicon/react"

import { ReviewCard } from "@/components/reviews/review-card"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Pagination,
  PaginationContent,
  PaginationItem,
} from "@/components/ui/pagination"
import { Skeleton } from "@/components/ui/skeleton"
import { useReviews } from "@/hooks/use-reviews"
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE,
  MAX_PAGE_SIZE,
} from "@/lib/query-schemas"

function parseInteger(value: string | null, fallback: number) {
  if (value === null || value.trim() === "") {
    return fallback
  }

  const parsed = Number(value)
  return Number.isInteger(parsed) ? parsed : fallback
}

export function ReviewsPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const page = Math.min(
    MAX_PAGE,
    Math.max(1, parseInteger(searchParams.get("page"), 1))
  )
  const pageSize = Math.min(
    MAX_PAGE_SIZE,
    Math.max(
      1,
      parseInteger(searchParams.get("pageSize"), DEFAULT_PAGE_SIZE)
    )
  )

  const reviews = useReviews({ page, pageSize })
  const items = reviews.data?.items ?? []
  const totalPages = reviews.data?.totalPages ?? 0

  const setPage = (nextPage: number) => {
    const params = new URLSearchParams(searchParams)

    if (nextPage <= 1) {
      params.delete("page")
    } else {
      params.set("page", String(nextPage))
    }

    setSearchParams(params, { replace: true })
  }

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 p-4 sm:p-6">
      <div>
        <h1 className="font-heading text-3xl tracking-tight">Reviews</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Public reviews from readers. Only the cover, title, review, rating and
          chosen quotes are shown — book files stay private.
        </p>
      </div>

      {reviews.isPending ? (
        <div className="flex flex-col gap-4">
          {Array.from({ length: 3 }, (_, index) => (
            <Skeleton className="h-36 w-full rounded-xl" key={index} />
          ))}
        </div>
      ) : null}

      {reviews.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Could not load reviews</AlertTitle>
          <AlertDescription>
            <p>
              {reviews.error instanceof Error
                ? reviews.error.message
                : "Unknown error."}
            </p>
            <Button
              className="mt-3"
              size="sm"
              variant="outline"
              onClick={() => void reviews.refetch()}
            >
              Try again
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {reviews.isSuccess && items.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>No reviews yet.</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col items-start gap-3">
            <p className="text-sm text-muted-foreground">
              Be the first to review a book from your library.
            </p>
            <Button render={<Link to="/" />} variant="outline">
              Go to My Library
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {items.length > 0 ? (
        <div className="flex flex-col gap-4">
          {items.map((review) => (
            <ReviewCard key={review.id} review={review} />
          ))}
        </div>
      ) : null}

      {totalPages > 1 ? (
        <Pagination>
          <PaginationContent>
            <PaginationItem>
              <Button
                disabled={page <= 1}
                size="sm"
                variant="outline"
                onClick={() => setPage(page - 1)}
              >
                <RiArrowLeftSLine />
                Previous
              </Button>
            </PaginationItem>
            <PaginationItem className="px-2 text-sm text-muted-foreground">
              Page {page} of {totalPages}
            </PaginationItem>
            <PaginationItem>
              <Button
                disabled={reviews.data?.hasNextPage !== true}
                size="sm"
                variant="outline"
                onClick={() => setPage(page + 1)}
              >
                Next
                <RiArrowRightSLine />
              </Button>
            </PaginationItem>
          </PaginationContent>
        </Pagination>
      ) : null}
    </div>
  )
}
