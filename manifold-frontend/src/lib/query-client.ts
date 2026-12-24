import { QueryClient } from "@tanstack/react-query"

import { ApiError } from "@/lib/api/client"

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      retry: (failureCount, error) => {
        // 4xx are answers (not found, forbidden, validation), not flaky transport.
        if (error instanceof ApiError) {
          return error.status >= 500 && failureCount < 2
        }

        return failureCount < 1
      },
    },
    mutations: {
      retry: false,
    },
  },
})
