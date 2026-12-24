import { apiRequest } from "@/lib/api/client"
import type {
  Paged,
  ReviewDto,
  ReviewLikeDto,
  ReviewPayload,
} from "@/lib/api/types"

export function getReviews(
  query: { page: number; pageSize: number },
  signal?: AbortSignal
): Promise<Paged<ReviewDto>> {
  const params = new URLSearchParams({
    page: String(query.page),
    pageSize: String(query.pageSize),
  })

  return apiRequest<Paged<ReviewDto>>(
    `/catalog/reviews?${params.toString()}`,
    { signal }
  )
}

export async function getBookReview(
  bookId: string,
  signal?: AbortSignal
): Promise<ReviewDto | null> {
  const result = await apiRequest<ReviewDto | undefined>(
    `/catalog/books/${bookId}/review`,
    { signal }
  )
  // 204 -> undefined; React Query v5 rejects undefined results from queryFn.
  return result ?? null
}

export function createBookReview(
  bookId: string,
  payload: ReviewPayload
): Promise<ReviewDto> {
  return apiRequest<ReviewDto>(`/catalog/books/${bookId}/review`, {
    method: "POST",
    body: payload,
  })
}

export function updateReview(
  reviewId: string,
  payload: ReviewPayload
): Promise<ReviewDto> {
  return apiRequest<ReviewDto>(`/catalog/reviews/${reviewId}`, {
    method: "PUT",
    body: payload,
  })
}

export function deleteReview(reviewId: string): Promise<void> {
  return apiRequest<void>(`/catalog/reviews/${reviewId}`, {
    method: "DELETE",
  })
}

export function setReviewLike(
  reviewId: string,
  like: boolean
): Promise<ReviewLikeDto> {
  return apiRequest<ReviewLikeDto>(`/catalog/reviews/${reviewId}/like`, {
    method: like ? "PUT" : "DELETE",
  })
}
