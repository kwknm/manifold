import { z } from "zod"

import type { BooksQuery } from "@/lib/api/types"

/** Server-side clamps from MVP-CONTRACT.md §6.5, applied to the URL as well. */
export const DEFAULT_PAGE_SIZE = 20
export const MAX_PAGE = 10_000
export const MAX_PAGE_SIZE = 100
export const MAX_SEARCH_LENGTH = 200

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const booksQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(MAX_PAGE).catch(1),
  pageSize: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_PAGE_SIZE)
    .catch(DEFAULT_PAGE_SIZE),
  search: z.string().trim().max(MAX_SEARCH_LENGTH).catch(""),
  // Only well-formed ids reach the API; a hand-edited URL cannot break the page.
  tagIds: z
    .array(z.string())
    .catch([])
    .transform((ids) => ids.filter((id) => UUID_PATTERN.test(id))),
})

export type BooksQueryValues = z.infer<typeof booksQuerySchema>

/** Reads the library state from the URL, falling back to defaults. */
export function parseBooksQuery(
  searchParams: URLSearchParams
): BooksQueryValues {
  return booksQuerySchema.parse({
    page: searchParams.get("page") ?? 1,
    pageSize: searchParams.get("pageSize") ?? DEFAULT_PAGE_SIZE,
    search: searchParams.get("search") ?? "",
    tagIds: searchParams.getAll("tagIds"),
  })
}

export function toBooksQuery(values: BooksQueryValues): BooksQuery {
  return {
    page: values.page,
    pageSize: values.pageSize,
    search: values.search === "" ? undefined : values.search,
    tagIds: values.tagIds,
  }
}

export function toSearchParams(
  values: Partial<BooksQueryValues>
): URLSearchParams {
  const params = new URLSearchParams()

  if (values.page !== undefined && values.page !== 1) {
    params.set("page", String(values.page))
  }

  if (values.pageSize !== undefined && values.pageSize !== DEFAULT_PAGE_SIZE) {
    params.set("pageSize", String(values.pageSize))
  }

  if (values.search) {
    params.set("search", values.search)
  }

  for (const tagId of values.tagIds ?? []) {
    params.append("tagIds", tagId)
  }

  return params
}
