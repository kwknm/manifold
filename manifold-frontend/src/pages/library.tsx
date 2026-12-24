import * as React from "react"
import { Link, useSearchParams } from "react-router-dom"
import {
  RiAddLine,
  RiArrowLeftSLine,
  RiArrowRightSLine,
  RiBookOpenLine,
  RiLoaderLine,
  RiSearchLine,
} from "@remixicon/react"
import { toast } from "sonner"

import { useAuth } from "@/components/auth-provider"
import { BookCard } from "@/components/book-card"
import { BookCover } from "@/components/book-cover"
import { TodayReadingPlansWidget } from "@/components/reading-plan/today-reading-plans-widget"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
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
import { Card, CardContent, CardHeader } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Pagination,
  PaginationContent,
  PaginationItem,
} from "@/components/ui/pagination"
import { Skeleton } from "@/components/ui/skeleton"
import { useContinueReading } from "@/hooks/use-continue-reading"
import { useBooks, useDeleteBook, useTags } from "@/hooks/use-library"
import type { Book, ContinueReadingItem } from "@/lib/api/types"
import { formatAuthors, formatBookCount } from "@/lib/book-format"
import {
  parseBooksQuery,
  toBooksQuery,
  toSearchParams,
  type BooksQueryValues,
} from "@/lib/query-schemas"

const SEARCH_DEBOUNCE_MS = 350

export function LibraryPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const queryValues = React.useMemo(
    () => parseBooksQuery(searchParams),
    [searchParams]
  )
  const booksQuery = React.useMemo(
    () => toBooksQuery(queryValues),
    [queryValues]
  )

  const applyQuery = React.useCallback(
    (patch: Partial<BooksQueryValues>) => {
      const next: BooksQueryValues = { ...queryValues, ...patch }

      // A new search or tag filter starts a new result set, so page 1 it is.
      if (patch.search !== undefined || patch.tagIds !== undefined) {
        next.page = 1
      }

      setSearchParams(toSearchParams(next), { replace: true })
    },
    [queryValues, setSearchParams]
  )

  const books = useBooks(booksQuery)
  const tags = useTags()
  const deleteBook = useDeleteBook()
  const { user } = useAuth()
  const continueReading = useContinueReading(user?.id)
  const continueItems = continueReading.data ?? []
  const [pendingDelete, setPendingDelete] = React.useState<Book | null>(null)

  const [searchDraft, setSearchDraft] = React.useState(queryValues.search)
  const [syncedSearch, setSyncedSearch] = React.useState(queryValues.search)

  // Adjust state during render when the URL changes elsewhere (back button,
  // the header search) instead of syncing through an effect.
  if (queryValues.search !== syncedSearch) {
    setSyncedSearch(queryValues.search)
    setSearchDraft(queryValues.search)
  }

  React.useEffect(() => {
    if (searchDraft === queryValues.search) {
      return
    }

    const timer = setTimeout(
      () => applyQuery({ search: searchDraft }),
      SEARCH_DEBOUNCE_MS
    )

    return () => clearTimeout(timer)
  }, [searchDraft, queryValues.search, applyQuery])

  const items = books.data?.items ?? []
  const totalPages = books.data?.totalPages ?? 0
  const hasFilters = queryValues.search !== "" || queryValues.tagIds.length > 0

  const toggleTag = (tagId: string) => {
    const tagIds = queryValues.tagIds.includes(tagId)
      ? queryValues.tagIds.filter((id) => id !== tagId)
      : [...queryValues.tagIds, tagId]

    applyQuery({ tagIds })
  }

  const handleDelete = async () => {
    if (pendingDelete === null) {
      return
    }

    try {
      await deleteBook.mutateAsync(pendingDelete.id)
      toast.success(`Deleted “${pendingDelete.title}”.`)
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not delete the book."
      )
    } finally {
      setPendingDelete(null)
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-4 sm:p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-heading text-3xl tracking-tight">My Library</h1>
          <p className="mt-1 flex items-center gap-2 text-sm text-muted-foreground">
            {books.isPending
              ? "Loading your books…"
              : formatBookCount(books.data?.totalCount ?? 0)}
            {books.isFetching && !books.isPending ? (
              <RiLoaderLine className="size-3.5 animate-spin" />
            ) : null}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Label className="sr-only" htmlFor="library-search">
              Search books
            </Label>
            <RiSearchLine className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="w-full pl-8 sm:w-64"
              id="library-search"
              placeholder="Title or author"
              type="search"
              value={searchDraft}
              onChange={(event) => setSearchDraft(event.target.value)}
            />
          </div>
          <Button render={<Link to="/books/new" />}>
            <RiAddLine />
            Upload book
          </Button>
        </div>
      </div>

      {tags.data !== undefined && tags.data.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs tracking-wide text-muted-foreground uppercase">
            Tags
          </span>
          {tags.data.map((tag) => {
            const isActive = queryValues.tagIds.includes(tag.id)

            return (
              <button
                aria-pressed={isActive}
                key={tag.id}
                type="button"
                onClick={() => toggleTag(tag.id)}
              >
                <Badge
                  className="gap-1.5"
                  variant={isActive ? "default" : "outline"}
                >
                  <span
                    aria-hidden
                    className="size-2 rounded-full"
                    style={{ backgroundColor: tag.colorHex }}
                  />
                  {tag.name}
                </Badge>
              </button>
            )
          })}
          {hasFilters ? (
            <Button
              size="xs"
              variant="ghost"
              onClick={() => applyQuery({ search: "", tagIds: [] })}
            >
              Clear filters
            </Button>
          ) : null}
        </div>
      ) : null}

      <TodayReadingPlansWidget />

      {continueItems.length > 0 ? (
        <ContinueReadingSection items={continueItems} />
      ) : null}

      {books.isPending ? <LibrarySkeleton /> : null}

      {books.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Could not load your library</AlertTitle>
          <AlertDescription>
            <p>
              {books.error instanceof Error
                ? books.error.message
                : "Unknown error."}
            </p>
            <Button
              className="mt-3"
              size="sm"
              variant="outline"
              onClick={() => void books.refetch()}
            >
              Try again
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {books.isSuccess && items.length === 0 ? (
        <EmptyLibrary
          hasFilters={hasFilters}
          onClear={() => applyQuery({ search: "", tagIds: [] })}
        />
      ) : null}

      {items.length > 0 ? (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {items.map((book) => (
            <BookCard book={book} key={book.id} onDelete={setPendingDelete} />
          ))}
        </div>
      ) : null}

      {totalPages > 1 ? (
        <Pagination>
          <PaginationContent>
            <PaginationItem>
              <Button
                disabled={queryValues.page <= 1}
                size="sm"
                variant="outline"
                onClick={() => applyQuery({ page: queryValues.page - 1 })}
              >
                <RiArrowLeftSLine />
                Previous
              </Button>
            </PaginationItem>
            <PaginationItem className="px-2 text-sm text-muted-foreground">
              Page {queryValues.page} of {totalPages}
            </PaginationItem>
            <PaginationItem>
              <Button
                disabled={books.data?.hasNextPage !== true}
                size="sm"
                variant="outline"
                onClick={() => applyQuery({ page: queryValues.page + 1 })}
              >
                Next
                <RiArrowRightSLine />
              </Button>
            </PaginationItem>
          </PaginationContent>
        </Pagination>
      ) : null}

      <AlertDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPendingDelete(null)
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Delete “{pendingDelete?.title}”?
            </AlertDialogTitle>
            <AlertDialogDescription>
              The book disappears from your catalog and its stored file is
              scheduled for cleanup. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleteBook.isPending}
              variant="destructive"
              onClick={() => void handleDelete()}
            >
              {deleteBook.isPending ? "Deleting…" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function ContinueReadingSection({ items }: { items: ContinueReadingItem[] }) {
  return (
    <section aria-label="Continue reading" className="flex flex-col gap-3">
      <h2 className="font-heading text-xl tracking-tight">Continue reading</h2>
      <div className="flex gap-3 overflow-x-auto pb-2">
        {items.map((item) => {
          const percent = Math.max(0, Math.min(100, Math.round(item.percent)))

          return (
            <Link
              className="flex min-w-60 shrink-0 items-center gap-3 rounded-xl border border-border p-3 transition-colors hover:bg-muted/50"
              key={item.id}
              to={`/books/${item.id}/read`}
            >
              <BookCover
                className="h-20 w-14 shrink-0 overflow-hidden rounded"
                src={item.coverUrl}
              />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="truncate text-sm font-medium">
                  {item.title}
                </span>
                <span className="truncate text-xs text-muted-foreground">
                  {formatAuthors(item.authors)}
                </span>
                <div
                  aria-label={`Reading progress for ${item.title}`}
                  aria-valuemax={100}
                  aria-valuemin={0}
                  aria-valuenow={percent}
                  className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-muted"
                  role="progressbar"
                >
                  <div
                    className="h-full rounded-full bg-primary"
                    style={{ width: `${percent}%` }}
                  />
                </div>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {percent}%
                </span>
              </div>
            </Link>
          )
        })}
      </div>
    </section>
  )
}

function EmptyLibrary({
  hasFilters,
  onClear,
}: {
  hasFilters: boolean
  onClear: () => void
}) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border px-6 py-16 text-center">
      <RiBookOpenLine className="size-8 text-muted-foreground" />
      <h2 className="font-heading text-xl">
        {hasFilters ? "Nothing matches those filters" : "Your library is empty"}
      </h2>
      <p className="max-w-sm text-sm text-muted-foreground">
        {hasFilters
          ? "Try another title or author, or clear the tag filter."
          : "Upload an EPUB, FB2, FB2.ZIP or PDF and the metadata is read from the file."}
      </p>
      {hasFilters ? (
        <Button variant="outline" onClick={onClear}>
          Clear filters
        </Button>
      ) : (
        <Button render={<Link to="/books/new" />}>
          <RiAddLine />
          Upload book
        </Button>
      )}
    </div>
  )
}

function LibrarySkeleton() {
  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
      {Array.from({ length: 10 }, (_, index) => (
        <Card className="gap-3 p-0" key={index}>
          <Skeleton className="aspect-2/3 w-full rounded-t-xl rounded-b-none" />
          <CardHeader className="gap-2 px-4">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-3 w-1/2" />
          </CardHeader>
          <CardContent className="px-4 pb-4">
            <Skeleton className="h-3 w-16" />
          </CardContent>
        </Card>
      ))}
    </div>
  )
}
