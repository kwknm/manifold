import * as React from "react"
import {
  RiDeleteBinLine,
  RiPencilLine,
  RiThumbUpFill,
  RiThumbUpLine,
} from "@remixicon/react"
import { toast } from "sonner"

import { BookCover } from "@/components/book-cover"
import { ReviewForm } from "@/components/reviews/review-form"
import { StarRating } from "@/components/reviews/star-rating"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { useDeleteReview, useSetReviewLike } from "@/hooks/use-reviews"
import type { ReviewDto } from "@/lib/api/types"

export function ReviewCard({ review }: { review: ReviewDto }) {
  const deleteReview = useDeleteReview()
  const setLike = useSetReviewLike()
  const [isEditing, setIsEditing] = React.useState(false)
  const [isConfirmingDelete, setIsConfirmingDelete] = React.useState(false)

  const handleLike = () => {
    setLike.mutate(
      { reviewId: review.id, like: !review.isLikedByMe },
      {
        onError: (error) => {
          toast.error(
            error instanceof Error
              ? error.message
              : "Could not update the like."
          )
        },
      }
    )
  }

  const handleDelete = async () => {
    try {
      await deleteReview.mutateAsync(review.id)
      toast.success("Review deleted.")
      setIsConfirmingDelete(false)
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not delete the review."
      )
    }
  }

  return (
    <>
      <Card>
        <CardContent className="flex gap-4">
          <div className="h-32 w-24 shrink-0 overflow-hidden rounded-md">
            <BookCover className="h-full w-full" src={review.coverUrl} />
          </div>

          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <CardTitle>{review.bookTitle}</CardTitle>
            <p className="text-xs font-medium text-muted-foreground">
              {review.authorName}
            </p>
            <StarRating rating={review.rating} />
            <p className="text-sm whitespace-pre-wrap">{review.content}</p>

            {review.quotes.length > 0 ? (
              <div className="flex flex-col gap-2">
                {review.quotes.map((quote, index) => (
                  <blockquote
                    className="border-l-2 border-border pl-3 text-sm text-muted-foreground"
                    key={`${review.id}-quote-${index}`}
                  >
                    {quote}
                  </blockquote>
                ))}
              </div>
            ) : null}

            <div className="mt-1 flex flex-wrap items-center gap-2">
              <Button
                aria-label="Like review"
                aria-pressed={review.isLikedByMe}
                disabled={setLike.isPending}
                onClick={handleLike}
                size="sm"
                type="button"
                variant="outline"
              >
                {review.isLikedByMe ? <RiThumbUpFill /> : <RiThumbUpLine />}
                <span>{review.likesCount}</span>
              </Button>

              {review.isMine ? (
                <>
                  <Button
                    aria-label="Edit review"
                    onClick={() => setIsEditing(true)}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    <RiPencilLine />
                    <span>Edit</span>
                  </Button>
                  <Button
                    aria-label="Delete review"
                    onClick={() => setIsConfirmingDelete(true)}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    <RiDeleteBinLine />
                    <span>Delete</span>
                  </Button>
                </>
              ) : null}
            </div>
          </div>
        </CardContent>
      </Card>

      {review.isMine && review.bookId != null ? (
        <Dialog open={isEditing} onOpenChange={setIsEditing}>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>Edit review</DialogTitle>
              <DialogDescription>
                Update your rating, review text and attached quotes.
              </DialogDescription>
            </DialogHeader>
            {isEditing ? (
              <ReviewForm
                bookId={review.bookId}
                key={review.id}
                onCancel={() => setIsEditing(false)}
                onSaved={() => setIsEditing(false)}
                review={review}
              />
            ) : null}
          </DialogContent>
        </Dialog>
      ) : null}

      {review.isMine ? (
        <AlertDialog
          open={isConfirmingDelete}
          onOpenChange={setIsConfirmingDelete}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete review?</AlertDialogTitle>
              <AlertDialogDescription>
                Your review disappears from the public feed and its likes are
                removed. This cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                disabled={deleteReview.isPending}
                variant="destructive"
                onClick={() => void handleDelete()}
              >
                {deleteReview.isPending ? "Deleting…" : "Delete"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ) : null}
    </>
  )
}
