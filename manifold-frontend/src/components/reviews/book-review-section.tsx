import * as React from "react"

import { ReviewCard } from "@/components/reviews/review-card"
import { ReviewForm } from "@/components/reviews/review-form"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Skeleton } from "@/components/ui/skeleton"
import { useBookReview } from "@/hooks/use-reviews"

export function BookReviewSection({ bookId }: { bookId: string }) {
  const review = useBookReview(bookId)
  const [isWriting, setIsWriting] = React.useState(false)

  return (
    <section aria-label="Your review" className="flex flex-col gap-3">
      <h2 className="font-heading text-xl tracking-tight">Your review</h2>

      {review.isPending ? <Skeleton className="h-32 w-full rounded-xl" /> : null}

      {review.isError ? (
        <Card>
          <CardContent className="flex flex-col items-start gap-3">
            <p className="text-sm text-muted-foreground">
              {review.error instanceof Error
                ? review.error.message
                : "Could not load your review."}
            </p>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void review.refetch()}
            >
              Try again
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {review.isSuccess && review.data === null ? (
        <Card>
          <CardContent className="flex flex-col items-start gap-3">
            <p className="text-sm text-muted-foreground">
              You haven't reviewed this book yet. Reviews are public to all
              users, but only the cover, title, your review, rating and chosen
              quotes are shared — never the book file.
            </p>
            <Button onClick={() => setIsWriting(true)}>Write a review</Button>
          </CardContent>
        </Card>
      ) : null}

      {review.isSuccess && review.data !== null ? (
        <ReviewCard review={review.data} />
      ) : null}

      <Dialog open={isWriting} onOpenChange={setIsWriting}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Write a review</DialogTitle>
            <DialogDescription>
              Only the cover, title, your review, rating and chosen quotes are
              shared with other readers.
            </DialogDescription>
          </DialogHeader>
          {isWriting ? (
            <ReviewForm
              bookId={bookId}
              key="new"
              onCancel={() => setIsWriting(false)}
              onSaved={() => setIsWriting(false)}
              review={null}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </section>
  )
}
