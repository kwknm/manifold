import { useQuery } from "@tanstack/react-query"

import { getContinueReading } from "@/lib/api/books"

export function useContinueReading(userId: string | undefined) {
  return useQuery({
    queryKey: ["books", "continue-reading", userId],
    queryFn: ({ signal }) => getContinueReading(6, signal),
    enabled: Boolean(userId),
  })
}
