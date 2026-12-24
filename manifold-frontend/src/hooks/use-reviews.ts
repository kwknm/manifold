import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"

import {
  createBookReview,
  deleteReview,
  getBookReview,
  getReviews,
  setReviewLike,
  updateReview,
} from "@/lib/api/reviews"
import type { ReviewPayload } from "@/lib/api/types"

export const reviewsRootKey = ["reviews"] as const

export const reviewsListQueryKey = (query: { page: number; pageSize: number }) =>
  ["reviews", "list", query] as const

export const bookReviewQueryKey = (bookId: string) =>
  ["reviews", "book", bookId] as const

export function useReviews(query: { page: number; pageSize: number }) {
  return useQuery({
    queryKey: reviewsListQueryKey(query),
    queryFn: ({ signal }) => getReviews(query, signal),
    placeholderData: keepPreviousData,
  })
}

export function useBookReview(bookId: string) {
  return useQuery({
    queryKey: bookReviewQueryKey(bookId),
    queryFn: ({ signal }) => getBookReview(bookId, signal),
    enabled: bookId !== "",
  })
}

export function useCreateBookReview(bookId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (payload: ReviewPayload) => createBookReview(bookId, payload),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: reviewsRootKey }),
  })
}

export function useUpdateReview() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({
      reviewId,
      payload,
    }: {
      reviewId: string
      payload: ReviewPayload
    }) => updateReview(reviewId, payload),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: reviewsRootKey }),
  })
}

export function useDeleteReview() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (reviewId: string) => deleteReview(reviewId),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: reviewsRootKey }),
  })
}

export function useSetReviewLike() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ reviewId, like }: { reviewId: string; like: boolean }) =>
      setReviewLike(reviewId, like),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: reviewsRootKey }),
  })
}
