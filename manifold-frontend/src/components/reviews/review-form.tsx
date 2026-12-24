import * as React from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { zodResolver } from "@hookform/resolvers/zod"
import { Controller, useForm } from "react-hook-form"
import { toast } from "sonner"

import { RatingInput } from "@/components/reviews/rating-input"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"
import {
  useCreateBookReview,
  useUpdateReview,
} from "@/hooks/use-reviews"
import { bookNotesQueryKey } from "@/hooks/use-reader-annotations"
import { getNotes } from "@/lib/api/annotations"
import { isApiError } from "@/lib/api/client"
import type { ReviewDto, ReviewPayload } from "@/lib/api/types"
import {
  reviewSchema,
  type ReviewFormValues,
} from "@/lib/review-schemas"

export function ReviewForm({
  bookId,
  review,
  onSaved,
  onCancel,
}: {
  bookId: string
  review: ReviewDto | null
  onSaved: () => void
  onCancel: () => void
}) {
  const queryClient = useQueryClient()
  const createReview = useCreateBookReview(bookId)
  const updateReview = useUpdateReview()
  const isPending = createReview.isPending || updateReview.isPending
  const [formError, setFormError] = React.useState<string | null>(null)

  const form = useForm<ReviewFormValues>({
    resolver: zodResolver(reviewSchema),
    defaultValues:
      review === null
        ? { content: "", rating: 0, quoteNoteIds: [] }
        : {
            content: review.content,
            rating: review.rating,
            quoteNoteIds: review.quoteNoteIds,
          },
    mode: "onTouched",
  })

  const notesQuery = useQuery({
    queryKey: bookNotesQueryKey(bookId),
    queryFn: ({ signal }) => getNotes(bookId, signal),
    enabled: bookId !== "",
  })

  const quoteNotes = React.useMemo(
    () =>
      (notesQuery.data ?? []).filter(
        (note) => note.quote !== null && note.quote.trim() !== ""
      ),
    [notesQuery.data]
  )

  const handleSubmit = async (values: ReviewFormValues) => {
    setFormError(null)

    const payload: ReviewPayload = {
      content: values.content.trim(),
      rating: values.rating,
      quoteNoteIds: values.quoteNoteIds,
    }

    try {
      if (review === null) {
        await createReview.mutateAsync(payload)
        toast.success("Review created.")
      } else {
        await updateReview.mutateAsync({ reviewId: review.id, payload })
        toast.success("Review updated.")
      }

      onSaved()
    } catch (error) {
      if (isApiError(error)) {
        const fields = error.fieldErrors()

        if (fields.content) {
          form.setError("content", { message: fields.content })
        }

        if (fields.rating) {
          form.setError("rating", { message: fields.rating })
        }

        if (error.status === 409) {
          setFormError(
            "You already have a review for this book. Edit your existing review instead."
          )
          void queryClient.invalidateQueries({ queryKey: ["reviews"] })
          return
        }

        if (
          error.status === 400 &&
          error.problem?.code === "Review.InvalidQuotes"
        ) {
          setFormError(error.message)
          void queryClient.invalidateQueries({
            queryKey: bookNotesQueryKey(bookId),
          })
          return
        }

        if (fields.quotenoteids) {
          setFormError(fields.quotenoteids)
          return
        }

        if (!fields.content && !fields.rating) {
          setFormError(error.message)
        }

        return
      }

      setFormError("Could not save the review.")
    }
  }

  return (
    <form
      className="flex flex-col gap-5"
      noValidate
      onSubmit={form.handleSubmit(handleSubmit)}
    >
      <FieldGroup>
        <Controller
          name="rating"
          control={form.control}
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel>Rating</FieldLabel>
              <RatingInput
                disabled={isPending}
                invalid={fieldState.invalid}
                onChange={field.onChange}
                value={field.value}
              />
              {fieldState.invalid && (
                <FieldError errors={[fieldState.error]} />
              )}
            </Field>
          )}
        />

        <Controller
          name="content"
          control={form.control}
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor="review-content">Review</FieldLabel>
              <Textarea
                {...field}
                aria-invalid={fieldState.invalid}
                id="review-content"
                placeholder="What did you think about this book?"
                rows={5}
              />
              {fieldState.invalid && (
                <FieldError errors={[fieldState.error]} />
              )}
            </Field>
          )}
        />

        <Controller
          name="quoteNoteIds"
          control={form.control}
          render={({ field, fieldState }) => (
            <FieldSet>
              <FieldLegend variant="label">Quotes (optional)</FieldLegend>
              {notesQuery.isPending ? (
                <p className="text-sm text-muted-foreground">
                  Loading quotes…
                </p>
              ) : notesQuery.isError ? (
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm text-destructive">
                    Could not load quotes
                  </p>
                  <Button
                    onClick={() => void notesQuery.refetch()}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    Retry
                  </Button>
                </div>
              ) : quoteNotes.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No quotes yet. Select text in the reader to add quotes first.
                </p>
              ) : (
                <FieldGroup data-slot="checkbox-group">
                  {quoteNotes.map((note) => (
                    <Field key={note.id} orientation="horizontal">
                      <Checkbox
                        checked={field.value.includes(note.id)}
                        disabled={isPending}
                        id={`review-quote-${note.id}`}
                        onCheckedChange={(checked) => {
                          field.onChange(
                            checked === true
                              ? [...field.value, note.id]
                              : field.value.filter((id) => id !== note.id)
                          )
                          field.onBlur()
                        }}
                      />
                      <FieldLabel
                        className="font-normal"
                        htmlFor={`review-quote-${note.id}`}
                      >
                        {note.quote}
                      </FieldLabel>
                    </Field>
                  ))}
                </FieldGroup>
              )}
              {fieldState.invalid && (
                <FieldError errors={[fieldState.error]} />
              )}
            </FieldSet>
          )}
        />
      </FieldGroup>

      {formError !== null ? (
        <p className="text-sm text-destructive" role="alert">
          {formError}
        </p>
      ) : null}

      <div className="flex items-center gap-2">
        <Button disabled={isPending} type="submit">
          {isPending
            ? "Saving…"
            : review === null
              ? "Create review"
              : "Save review"}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
