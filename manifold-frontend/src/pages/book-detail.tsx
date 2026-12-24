import * as React from "react"
import { Link, useNavigate, useParams } from "react-router-dom"
import { useQuery } from "@tanstack/react-query"
import { zodResolver } from "@hookform/resolvers/zod"
import { Controller, useForm } from "react-hook-form"
import type { z } from "zod"
import {
  RiArrowLeftSLine,
  RiBookOpenLine,
  RiDeleteBinLine,
  RiDownloadLine,
  RiPencilLine,
} from "@remixicon/react"
import { toast } from "sonner"

import { BookCover } from "@/components/book-cover"
import { ReadingPlanBookCard } from "@/components/reading-plan/reading-plan-book-card"
import { BookReviewSection } from "@/components/reviews/book-review-section"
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
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import {
  useBook,
  useBookFile,
  useBookFileInfo,
  useDeleteBook,
  useTags,
  useUpdateBook,
} from "@/hooks/use-library"
import { isApiError } from "@/lib/api/client"
import { getReadingProgress } from "@/lib/api/books"
import type { Book } from "@/lib/api/types"
import {
  formatAuthors,
  formatBookFormatLabel,
  formatIsbn,
  formatPageCount,
} from "@/lib/book-format"
import { READER_MESSAGES } from "@/lib/reader/messages"
import { updateBookSchema, splitAuthors } from "@/lib/book-schemas"
import { getContrastTextColor } from "@/lib/utils"

type UpdateValues = z.infer<typeof updateBookSchema>

export function BookDetailPage() {
  const { bookId = "" } = useParams()
  const book = useBook(bookId)

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 p-4 sm:p-6">
      <Button
        className="self-start"
        render={<Link to="/" />}
        size="sm"
        variant="ghost"
      >
        <RiArrowLeftSLine />
        Back to library
      </Button>

      {book.isPending ? <BookSkeleton /> : null}

      {book.isError ? (
        <BookError error={book.error} onRetry={() => void book.refetch()} />
      ) : null}

      {book.isSuccess ? <BookDetails book={book.data} /> : null}
    </div>
  )
}

function BookDetails({ book }: { book: Book }) {
  const navigate = useNavigate()
  const tags = useTags()
  const file = useBookFile(book.id)
  const fileInfo = useBookFileInfo(book.id)
  const progress = useQuery({
    queryKey: ["reading-progress", book.id],
    queryFn: ({ signal }) => getReadingProgress(book.id, signal),
    retry: false,
  })
  const isFinished = progress.data?.status === "finished"
  const formatLabel =
    fileInfo.data !== undefined
      ? formatBookFormatLabel(fileInfo.data.fileName, fileInfo.data.contentType)
      : null
  const remove = useDeleteBook()
  const update = useUpdateBook(book.id)

  const [isEditing, setIsEditing] = React.useState(false)
  const [isConfirmingDelete, setIsConfirmingDelete] = React.useState(false)
  const [formError, setFormError] = React.useState<string | null>(null)

  const form = useForm<UpdateValues>({
    resolver: zodResolver(updateBookSchema),
    defaultValues: toFormValues(book),
    mode: "onTouched",
  })

  const handleDownload = async () => {
    try {
      const presigned = await file.mutateAsync()
      // The URL points at object storage, not at the API.
      window.open(presigned.url, "_blank", "noopener,noreferrer")
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not prepare the file."
      )
    }
  }

  const handleUpdate = async (values: UpdateValues) => {
    setFormError(null)

    try {
      await update.mutateAsync({
        title: values.title,
        authors: splitAuthors(values.authors),
        isbn: values.isbn,
        tagIds: values.tagIds,
      })
      setIsEditing(false)
      toast.success("Saved.")
    } catch (error) {
      if (isApiError(error)) {
        for (const [field, message] of Object.entries(error.fieldErrors())) {
          if (field === "title" || field === "authors" || field === "isbn") {
            form.setError(field, { message })
          }
        }

        setFormError(error.message)
        return
      }

      setFormError("Could not save the book.")
    }
  }

  const handleDelete = async () => {
    try {
      await remove.mutateAsync(book.id)
      toast.success(`Deleted “${book.title}”.`)
      navigate("/", { replace: true })
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not delete the book."
      )
    } finally {
      setIsConfirmingDelete(false)
    }
  }

  return (
    <div className="flex flex-col gap-8">
    <div className="flex flex-col gap-8 sm:flex-row">
      <BookCover
        className="h-60 w-40 shrink-0 rounded-lg shadow-lg sm:h-72 sm:w-48"
        src={book.coverUrl}
      />

      <div className="flex flex-1 flex-col gap-6">
        <div>
          <h1 className="font-heading text-3xl tracking-tight">{book.title}</h1>
          <p className="mt-1 text-muted-foreground">
            {formatAuthors(book.authors)}
          </p>
        </div>

        <dl className="grid grid-cols-[6rem_1fr] gap-x-4 gap-y-2 text-sm">
          <dt className="text-muted-foreground">Format</dt>
          <dd>
            {fileInfo.isPending
              ? "Loading…"
              : (formatLabel ?? "Unknown")}
          </dd>
          <dt className="text-muted-foreground">ISBN</dt>
          <dd>{formatIsbn(book)}</dd>
          <dt className="text-muted-foreground">Pages</dt>
          <dd>{formatPageCount(book.pageCount)}</dd>
          <dt className="text-muted-foreground">Tags</dt>
          <dd className="flex flex-wrap gap-1.5">
            {book.tags.length > 0
              ? book.tags.map((tag) => (
                  <Badge
                    className="gap-1.5 border-transparent"
                    key={tag.id}
                    style={{
                      backgroundColor: tag.colorHex,
                      color: getContrastTextColor(tag.colorHex),
                    }}
                  >
                    {tag.name}
                  </Badge>
                ))
              : "No tags"}
          </dd>
        </dl>

        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => navigate(`/books/${book.id}/read`)}>
            <RiBookOpenLine />
            {READER_MESSAGES.read}
          </Button>
          <Button
            disabled={file.isPending}
            onClick={() => void handleDownload()}
          >
            <RiDownloadLine />
            {file.isPending ? "Preparing…" : "Download"}
          </Button>
          <Button variant="outline" onClick={() => setIsEditing(true)}>
            <RiPencilLine />
            Edit
          </Button>
          <Button
            variant="destructive"
            onClick={() => setIsConfirmingDelete(true)}
          >
            <RiDeleteBinLine />
            Delete
          </Button>
        </div>
      </div>
    </div>

      <ReadingPlanBookCard bookId={book.id} isFinished={isFinished} />

      <BookReviewSection bookId={book.id} />

      <Dialog
        open={isEditing}
        onOpenChange={(open) => {
          setIsEditing(open)
          if (!open) {
            form.reset(toFormValues(book))
            setFormError(null)
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit book</DialogTitle>
            <DialogDescription>
              Metadata is read from the file, so these fields start from what
              was extracted.
            </DialogDescription>
          </DialogHeader>

          <form
            className="flex flex-col gap-5"
            noValidate
            onSubmit={form.handleSubmit(handleUpdate)}
          >
            <FieldGroup>
              <Controller
                name="title"
                control={form.control}
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel htmlFor="edit-title">Title</FieldLabel>
                    <Input
                      {...field}
                      aria-invalid={fieldState.invalid}
                      id="edit-title"
                    />
                    {fieldState.invalid && (
                      <FieldError errors={[fieldState.error]} />
                    )}
                  </Field>
                )}
              />

              <Controller
                name="authors"
                control={form.control}
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel htmlFor="edit-authors">Authors</FieldLabel>
                    <Input
                      {...field}
                      aria-invalid={fieldState.invalid}
                      id="edit-authors"
                      placeholder="Frank Herbert, Kevin J. Anderson"
                    />
                    <FieldDescription>
                      Separate names with commas. Clearing the field removes all
                      authors.
                    </FieldDescription>
                    {fieldState.invalid && (
                      <FieldError errors={[fieldState.error]} />
                    )}
                  </Field>
                )}
              />

              <Controller
                name="isbn"
                control={form.control}
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel htmlFor="edit-isbn">ISBN</FieldLabel>
                    <Input
                      {...field}
                      aria-invalid={fieldState.invalid}
                      id="edit-isbn"
                      placeholder="9780441013593"
                    />
                    {fieldState.invalid && (
                      <FieldError errors={[fieldState.error]} />
                    )}
                  </Field>
                )}
              />

              <Controller
                name="tagIds"
                control={form.control}
                render={({ field, fieldState }) => (
                  <FieldSet>
                    <FieldLegend variant="label">Tags</FieldLegend>
                    {tags.isSuccess && tags.data.length > 0 ? (
                      <FieldGroup data-slot="checkbox-group">
                        {tags.data.map((tag) => (
                          <Field key={tag.id} orientation="horizontal">
                            <Checkbox
                              checked={field.value.includes(tag.id)}
                              id={`edit-tag-${tag.id}`}
                              onCheckedChange={(checked) => {
                                field.onChange(
                                  checked === true
                                    ? [...field.value, tag.id]
                                    : field.value.filter((id) => id !== tag.id)
                                )
                                field.onBlur()
                              }}
                            />
                            <FieldLabel
                              className="font-normal"
                              htmlFor={`edit-tag-${tag.id}`}
                            >
                              <span
                                aria-hidden
                                className="size-2 rounded-full"
                                style={{ backgroundColor: tag.colorHex }}
                              />
                              {tag.name}
                            </FieldLabel>
                          </Field>
                        ))}
                      </FieldGroup>
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        No tags yet.{" "}
                        <Link
                          className="underline underline-offset-4"
                          to="/tags"
                        >
                          Create one first
                        </Link>
                        .
                      </p>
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
              <Button disabled={update.isPending} type="submit">
                {update.isPending ? "Saving…" : "Save changes"}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsEditing(false)}
              >
                Cancel
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={isConfirmingDelete}
        onOpenChange={setIsConfirmingDelete}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{book.title}”?</AlertDialogTitle>
            <AlertDialogDescription>
              The book disappears from your catalog and its stored file is
              scheduled for cleanup. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={remove.isPending}
              variant="destructive"
              onClick={() => void handleDelete()}
            >
              {remove.isPending ? "Deleting…" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function toFormValues(book: Book): UpdateValues {
  return {
    title: book.title,
    authors: book.authors.join(", "),
    isbn: book.isbn ?? "",
    tagIds: book.tags.map((tag) => tag.id),
  }
}

function BookError({
  error,
  onRetry,
}: {
  error: unknown
  onRetry: () => void
}) {
  const isMissing = isApiError(error) && error.status === 404
  const message =
    error instanceof Error ? error.message : "Could not load the book."

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {isMissing
            ? "This book is not in your library"
            : "Could not load the book"}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col items-start gap-4">
        <p className="text-sm text-muted-foreground">
          {isMissing
            ? "It may have been deleted, or the link belongs to another account."
            : message}
        </p>
        <div className="flex items-center gap-2">
          <Button render={<Link to="/" />} variant="outline">
            Back to library
          </Button>
          {isMissing ? null : <Button onClick={onRetry}>Try again</Button>}
        </div>
      </CardContent>
    </Card>
  )
}

function BookSkeleton() {
  return (
    <div className="flex flex-col gap-8 sm:flex-row">
      <Skeleton className="h-60 w-40 shrink-0 rounded-lg sm:h-72 sm:w-48" />
      <div className="flex flex-1 flex-col gap-4">
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-4 w-1/3" />
        <Skeleton className="h-24 w-full" />
      </div>
    </div>
  )
}
