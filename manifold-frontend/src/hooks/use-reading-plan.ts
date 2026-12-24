import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"

import {
  deleteReadingPlan,
  getReadingPlan,
  getReadingVolume,
  getTodayReadingPlans,
  previewReadingPlan,
  recalculateReadingPlan,
  saveReadingPlan,
} from "@/lib/api/reading-plan"
import type {
  ReadingPlanConstraints,
  ReadingVolume,
} from "@/lib/api/types"

export const readingPlanQueryKey = (bookId: string) =>
  ["reading-plan", bookId] as const

export const readingVolumeQueryKey = (bookId: string) =>
  ["reading-volume", bookId] as const

export const todayReadingPlansQueryKey = [
  "books",
  "today-reading-plans",
] as const

export function useTodayReadingPlans(enabled = true) {
  return useQuery({
    queryKey: todayReadingPlansQueryKey,
    queryFn: ({ signal }) => getTodayReadingPlans(signal),
    enabled,
    retry: false,
  })
}

function retryDelaySeconds(volume: ReadingVolume | undefined): number {
  return Math.max(1, Math.ceil(volume?.retryAfterSeconds ?? 2))
}

export function useReadingPlan(bookId: string, enabled = true) {
  return useQuery({
    queryKey: readingPlanQueryKey(bookId),
    queryFn: ({ signal }) => getReadingPlan(bookId, signal),
    enabled: Boolean(bookId) && enabled,
    retry: false,
  })
}

export function useReadingVolume(bookId: string, enabled = true) {
  return useQuery({
    queryKey: readingVolumeQueryKey(bookId),
    queryFn: ({ signal }) => getReadingVolume(bookId, signal),
    enabled: Boolean(bookId) && enabled,
    retry: false,
    refetchInterval: (query) => {
      const data = query.state.data
      if (!data || data.state === "ready") {
        return false
      }
      return retryDelaySeconds(data) * 1000
    },
    refetchIntervalInBackground: false,
  })
}

export function usePreviewReadingPlan(bookId: string) {
  return useMutation({
    mutationFn: (constraints: ReadingPlanConstraints) =>
      previewReadingPlan(bookId, constraints),
  })
}

export function useSaveReadingPlan(bookId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (constraints: ReadingPlanConstraints) =>
      saveReadingPlan(bookId, constraints),
    onSuccess: (plan) => {
      queryClient.setQueryData(readingPlanQueryKey(bookId), plan)
      return queryClient.invalidateQueries({ queryKey: ["books"] })
    },
  })
}

export function useRecalculateReadingPlan(bookId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: () => recalculateReadingPlan(bookId),
    onSuccess: (plan) => {
      queryClient.setQueryData(readingPlanQueryKey(bookId), plan)
      return queryClient.invalidateQueries({ queryKey: ["books"] })
    },
  })
}

export function useDeleteReadingPlan(bookId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: () => deleteReadingPlan(bookId),
    onSuccess: () => {
      queryClient.setQueryData(readingPlanQueryKey(bookId), null)
      return queryClient.invalidateQueries({ queryKey: ["books"] })
    },
  })
}
