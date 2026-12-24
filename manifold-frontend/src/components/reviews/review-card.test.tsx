import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { ReviewCard } from "@/components/reviews/review-card"
import { deleteReview, setReviewLike } from "@/lib/api/reviews"
import type { ReviewDto } from "@/lib/api/types"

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

const foreignReview: ReviewDto = {
  id: "review-1",
  bookId: null,
  bookTitle: "Foreign Reader Book",
  coverUrl: null,
  authorName: "other_reader",
  content: "<script>alert(1)</script>",
  rating: 4.5,
  quotes: ["Foreign attached quote"],
  quoteNoteIds: [],
  likesCount: 2,
  isLikedByMe: false,
  isMine: false,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
}

const ownReview: ReviewDto = {
  ...foreignReview,
  id: "review-2",
  bookId: "book-1",
  bookTitle: "My Book",
  authorName: "reader",
  content: "My review text",
  quotes: [],
  quoteNoteIds: [],
  likesCount: 0,
  isMine: true,
}

function renderCard(review: ReviewDto) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })

  return render(
    <QueryClientProvider client={queryClient}>
      <ReviewCard review={review} />
    </QueryClientProvider>
  )
}

describe("ReviewCard", () => {
  beforeEach(() => {
    vi.mocked(deleteReview).mockReset()
    vi.mocked(setReviewLike).mockReset()
  })

  it("renders a foreign review without links, edit or delete controls", () => {
    const { container } = renderCard(foreignReview)

    expect(screen.getByText("Foreign Reader Book")).toBeInTheDocument()
    expect(screen.getByText("other_reader", { exact: true })).toBeInTheDocument()
    expect(
      screen.getByText("<script>alert(1)</script>")
    ).toBeInTheDocument()
    expect(screen.getByText("Foreign attached quote")).toBeInTheDocument()
    expect(screen.getByText("4.5")).toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: "Edit review" })
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: "Delete review" })
    ).not.toBeInTheDocument()
    expect(container.querySelectorAll("a")).toHaveLength(0)
    expect(container.querySelector("script")).toBeNull()
  })

  it("likes and unlikes a review", async () => {
    vi.mocked(setReviewLike).mockResolvedValue({
      likesCount: 3,
      isLikedByMe: true,
    })
    renderCard(foreignReview)

    fireEvent.click(screen.getByRole("button", { name: "Like review" }))

    await waitFor(() =>
      expect(setReviewLike).toHaveBeenCalledWith("review-1", true)
    )
  })

  it("unlikes when already liked", async () => {
    vi.mocked(setReviewLike).mockResolvedValue({
      likesCount: 1,
      isLikedByMe: false,
    })
    renderCard({ ...foreignReview, isLikedByMe: true, likesCount: 2 })

    const likeButton = screen.getByRole("button", { name: "Like review" })
    expect(likeButton).toHaveAttribute("aria-pressed", "true")

    fireEvent.click(likeButton)

    await waitFor(() =>
      expect(setReviewLike).toHaveBeenCalledWith("review-1", false)
    )
  })

  it("requires confirmation before deleting an own review", async () => {
    vi.mocked(deleteReview).mockResolvedValue(undefined)
    renderCard(ownReview)

    expect(
      screen.getByRole("button", { name: "Edit review" })
    ).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "Delete review" }))
    expect(deleteReview).not.toHaveBeenCalled()

    const dialog = screen.getByRole("alertdialog", { name: "Delete review?" })
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Delete" })
    )

    await waitFor(() => expect(deleteReview).toHaveBeenCalledTimes(1))
    expect(deleteReview).toHaveBeenCalledWith("review-2")
  })
})
