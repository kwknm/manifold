import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { ReviewForm } from "@/components/reviews/review-form"
import { getNotes } from "@/lib/api/annotations"
import { ApiError } from "@/lib/api/client"
import { createBookReview, updateReview } from "@/lib/api/reviews"
import type { BookNoteDto, ReviewDto } from "@/lib/api/types"

vi.mock("@/lib/api/reviews", () => ({
  createBookReview: vi.fn(),
  updateReview: vi.fn(),
  getReviews: vi.fn(),
  getBookReview: vi.fn(),
  deleteReview: vi.fn(),
  setReviewLike: vi.fn(),
}))

vi.mock("@/lib/api/annotations", () => ({
  getNotes: vi.fn(),
  getBookmarks: vi.fn(),
  createBookmark: vi.fn(),
  deleteBookmark: vi.fn(),
  createNote: vi.fn(),
  updateNote: vi.fn(),
  deleteNote: vi.fn(),
}))

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}))

const notes: BookNoteDto[] = [
  {
    id: "note-1",
    bookId: "book-1",
    locationType: "epub",
    locationVersion: 1,
    location: '{"type":"epub","cfi":"secret-location"}',
    quote: "Quote text",
    comment: "Private comment",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  },
  {
    id: "note-2",
    bookId: "book-1",
    locationType: "epub",
    locationVersion: 1,
    location: '{"type":"epub","cfi":"other-location"}',
    quote: null,
    comment: "Only my private comment, no quote",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  },
]

const ownReview: ReviewDto = {
  id: "review-1",
  bookId: "book-1",
  bookTitle: "Some Book",
  coverUrl: null,
  authorName: "reader",
  content: "Existing review",
  rating: 4.5,
  quotes: ["Quote text"],
  quoteNoteIds: ["note-1"],
  likesCount: 0,
  isLikedByMe: false,
  isMine: true,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
}

function renderForm(
  review: ReviewDto | null,
  onSaved = vi.fn(),
  onCancel = vi.fn()
) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })

  render(
    <QueryClientProvider client={queryClient}>
      <ReviewForm
        bookId="book-1"
        onCancel={onCancel}
        onSaved={onSaved}
        review={review}
      />
    </QueryClientProvider>
  )

  return { onSaved, onCancel }
}

describe("ReviewForm", () => {
  beforeEach(() => {
    vi.mocked(getNotes).mockReset()
    vi.mocked(createBookReview).mockReset()
    vi.mocked(updateReview).mockReset()
    vi.mocked(getNotes).mockResolvedValue(notes)
  })

  it("shows only quotes and hides comments and locations", async () => {
    renderForm(null)

    expect(await screen.findByText("Quote text")).toBeInTheDocument()
    expect(
      screen.queryByText("Only my private comment, no quote")
    ).not.toBeInTheDocument()
    expect(screen.queryByText("Private comment")).not.toBeInTheDocument()
    expect(
      screen.queryByText('{"type":"epub","cfi":"secret-location"}')
    ).not.toBeInTheDocument()
    expect(screen.getAllByRole("checkbox")).toHaveLength(1)
  })

  it("selects a half-star rating", async () => {
    renderForm(null)

    const button = screen.getByRole("button", { name: "Rate 4.5 stars" })
    fireEvent.click(button)

    expect(button).toHaveAttribute("aria-pressed", "true")
    expect(screen.getByText("4.5")).toBeInTheDocument()
  })

  it("blocks empty create submit with validation errors", async () => {
    renderForm(null)

    await screen.findByText("Quote text")
    fireEvent.click(screen.getByRole("button", { name: "Create review" }))

    expect(
      await screen.findByText("Rating must be between 0.5 and 5 in steps of 0.5.")
    ).toBeInTheDocument()
    expect(screen.getByText("Review text is required.")).toBeInTheDocument()
    expect(createBookReview).not.toHaveBeenCalled()
  })

  it("prefills edit values and submits trimmed content without unchecked quote", async () => {
    vi.mocked(updateReview).mockResolvedValue(ownReview)
    const { onSaved } = renderForm(ownReview)

    await screen.findByText("Quote text")
    const checkbox = screen.getByRole("checkbox")
    expect(checkbox).toBeChecked()

    fireEvent.change(screen.getByLabelText("Review"), {
      target: { value: "  Updated review  " },
    })
    fireEvent.click(checkbox)
    fireEvent.click(screen.getByRole("button", { name: "Save review" }))

    await waitFor(() =>
      expect(updateReview).toHaveBeenCalledWith("review-1", {
        content: "Updated review",
        rating: 4.5,
        quoteNoteIds: [],
      })
    )
    expect(onSaved).toHaveBeenCalledTimes(1)
  })

  it("shows a conflict message when a review already exists", async () => {
    vi.mocked(createBookReview).mockRejectedValue(
      new ApiError(409, "A review for this book already exists.", {
        title: "Review.AlreadyExists",
        status: 409,
        code: "Review.AlreadyExists",
        detail: "A review for this book already exists.",
      })
    )
    const { onSaved } = renderForm(null)

    await screen.findByText("Quote text")
    fireEvent.click(screen.getByRole("button", { name: "Rate 4 stars" }))
    fireEvent.change(screen.getByLabelText("Review"), {
      target: { value: "Nice book" },
    })
    fireEvent.click(screen.getByRole("button", { name: "Create review" }))

    expect(
      await screen.findByRole("alert")
    ).toHaveTextContent(/already have a review/i)
    expect(onSaved).not.toHaveBeenCalled()
  })
})
