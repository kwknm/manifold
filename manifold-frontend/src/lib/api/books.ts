import { apiRequest, apiUpload, type UploadOptions } from "@/lib/api/client"
import type {
  Book,
  BookFile,
  BooksQuery,
  ContinueReadingItem,
  Paged,
  PutReadingProgressPayload,
  ReadingProgressDto,
  UpdateBookPayload,
  UploadedBook,
} from "@/lib/api/types"
import { resolveBookContentType } from "@/lib/book-format"

function toQueryString(query: BooksQuery) {
  const params = new URLSearchParams()

  params.set("page", String(query.page))
  params.set("pageSize", String(query.pageSize))

  const search = query.search?.trim()
  if (search) {
    params.set("search", search)
  }

  // Repeated keys: the ASP.NET binder maps them onto `Guid[] TagIds`.
  for (const tagId of query.tagIds ?? []) {
    params.append("tagIds", tagId)
  }

  return params.toString()
}

export function getMyBooks(
  query: BooksQuery,
  signal?: AbortSignal
): Promise<Paged<Book>> {
  return apiRequest<Paged<Book>>(`/catalog/books/my?${toQueryString(query)}`, {
    signal,
  })
}

export function getBook(id: string, signal?: AbortSignal): Promise<Book> {
  return apiRequest<Book>(`/catalog/books/${id}`, { signal })
}

export function getBookFile(
  id: string,
  signal?: AbortSignal
): Promise<BookFile> {
  return apiRequest<BookFile>(`/catalog/books/${id}/file`, { signal })
}

export function updateBook(
  id: string,
  payload: UpdateBookPayload
): Promise<Book> {
  return apiRequest<Book>(`/catalog/books/${id}`, {
    method: "PATCH",
    body: payload,
  })
}

export function deleteBook(id: string): Promise<void> {
  return apiRequest<void>(`/catalog/books/${id}`, { method: "DELETE" })
}

export function uploadBook(
  file: File,
  tagIds: string[],
  options?: UploadOptions
): Promise<UploadedBook> {
  const formData = new FormData()
  const normalizedFile = new File([file], file.name, {
    type: resolveBookContentType(file.name),
  })
  formData.append("File", normalizedFile)

  // The endpoint takes a comma-separated list; duplicates are dropped server-side.
  if (tagIds.length > 0) {
    formData.append("TagIds", tagIds.join(","))
  }

  return apiUpload<UploadedBook>("/catalog/books", formData, options)
}

export async function getReadingProgress(
  id: string,
  signal?: AbortSignal
): Promise<ReadingProgressDto | null> {
  const result = await apiRequest<ReadingProgressDto | undefined>(
    `/catalog/books/${id}/progress`,
    { signal }
  )
  // 204 -> undefined; React Query v5 rejects undefined results from queryFn.
  return result ?? null
}

export function putReadingProgress(
  id: string,
  payload: PutReadingProgressPayload,
  options?: { signal?: AbortSignal; keepalive?: boolean }
): Promise<ReadingProgressDto> {
  return apiRequest<ReadingProgressDto>(`/catalog/books/${id}/progress`, {
    method: "PUT",
    body: payload,
    signal: options?.signal,
    keepalive: options?.keepalive,
  })
}

export function deleteReadingProgress(
  id: string,
  signal?: AbortSignal
): Promise<void> {
  return apiRequest<void>(`/catalog/books/${id}/progress`, {
    method: "DELETE",
    signal,
  })
}

export function getContinueReading(
  limit = 6,
  signal?: AbortSignal
): Promise<ContinueReadingItem[]> {
  const params = new URLSearchParams({ limit: String(limit) })
  return apiRequest<ContinueReadingItem[]>(
    `/catalog/books/continue-reading?${params.toString()}`,
    { signal }
  )
}
