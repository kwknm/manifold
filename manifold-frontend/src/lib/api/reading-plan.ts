import { ApiError, apiRequest } from "@/lib/api/client"
import type {
  ReadingPlan,
  ReadingPlanConstraints,
  ReadingPlanPreview,
  ReadingVolume,
  TodayReadingPlans,
} from "@/lib/api/types"

const basePath = (bookId: string) => `/catalog/books/${bookId}`

export function getReadingVolume(
  bookId: string,
  signal?: AbortSignal
): Promise<ReadingVolume> {
  return apiRequest<ReadingVolume>(`${basePath(bookId)}/reading-volume`, {
    signal,
  })
}

export function previewReadingPlan(
  bookId: string,
  constraints: ReadingPlanConstraints,
  signal?: AbortSignal
): Promise<ReadingPlanPreview> {
  return apiRequest<ReadingPlanPreview>(`${basePath(bookId)}/plan/preview`, {
    method: "POST",
    body: constraints,
    signal,
  })
}

export function saveReadingPlan(
  bookId: string,
  constraints: ReadingPlanConstraints
): Promise<ReadingPlan> {
  return apiRequest<ReadingPlan>(`${basePath(bookId)}/plan`, {
    method: "PUT",
    body: constraints,
  })
}

export async function getReadingPlan(
  bookId: string,
  signal?: AbortSignal
): Promise<ReadingPlan | null> {
  const result = await apiRequest<ReadingPlan | undefined>(
    `${basePath(bookId)}/plan`,
    { signal }
  )
  return result ?? null
}

export function recalculateReadingPlan(
  bookId: string
): Promise<ReadingPlan> {
  return apiRequest<ReadingPlan>(`${basePath(bookId)}/plan/recalculate`, {
    method: "POST",
  })
}

export function deleteReadingPlan(bookId: string): Promise<void> {
  return apiRequest<void>(`${basePath(bookId)}/plan`, {
    method: "DELETE",
  })
}

export function getTodayReadingPlans(
  signal?: AbortSignal
): Promise<TodayReadingPlans> {
  return apiRequest<TodayReadingPlans>("/catalog/books/plans/today", {
    signal,
  })
}

export function isVolumePendingError(error: unknown): error is ApiError {
  return (
    error instanceof ApiError &&
    error.status === 409 &&
    error.problem?.code === "BookVolumePending"
  )
}

export function isVolumeFailedError(error: unknown): error is ApiError {
  return (
    error instanceof ApiError &&
    error.status === 409 &&
    error.problem?.code === "BookVolumeFailed"
  )
}

export function isBookFinishedError(error: unknown): error is ApiError {
  return (
    error instanceof ApiError &&
    error.status === 409 &&
    error.problem?.code === "BookFinished"
  )
}
