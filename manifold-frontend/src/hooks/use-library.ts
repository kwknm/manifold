import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query"

import {
  deleteBook,
  getBook,
  getBookFile,
  getMyBooks,
  updateBook,
  uploadBook,
} from "@/lib/api/books"
import type { UploadOptions } from "@/lib/api/client"
import { createTag, deleteTag, getTags, updateTag } from "@/lib/api/tags"
import type { BooksQuery, TagPayload, UpdateBookPayload } from "@/lib/api/types"

export const booksQueryKey = (query: BooksQuery) => ["books", query] as const
export const bookQueryKey = (id: string) => ["book", id] as const
export const bookFileQueryKey = (id: string) => ["book-file", id] as const
export const tagsQueryKey = ["tags"] as const

function invalidateBookLists(queryClient: QueryClient) {
  return queryClient.invalidateQueries({ queryKey: ["books"] })
}

export function useBooks(query: BooksQuery) {
  return useQuery({
    queryKey: booksQueryKey(query),
    queryFn: ({ signal }) => getMyBooks(query, signal),
  })
}

export function useBook(id: string) {
  return useQuery({
    queryKey: bookQueryKey(id),
    queryFn: ({ signal }) => getBook(id, signal),
  })
}

export function useTags() {
  return useQuery({
    queryKey: tagsQueryKey,
    queryFn: ({ signal }) => getTags(signal),
  })
}

export function useDeleteBook() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (id: string) => deleteBook(id),
    onSuccess: (_result, id) => {
      queryClient.removeQueries({ queryKey: bookQueryKey(id) })
      // Deleting a book cascades to its review, so the public feed is stale too.
      void queryClient.invalidateQueries({ queryKey: ["reviews"] })
      return invalidateBookLists(queryClient)
    },
  })
}

export function useUpdateBook(id: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (payload: UpdateBookPayload) => updateBook(id, payload),
    onSuccess: (book) => {
      queryClient.setQueryData(bookQueryKey(id), book)
      return invalidateBookLists(queryClient)
    },
  })
}

export function useUploadBook() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({
      file,
      tagIds,
      options,
    }: {
      file: File
      tagIds: string[]
      options?: UploadOptions
    }) => uploadBook(file, tagIds, options),
    onSuccess: () => invalidateBookLists(queryClient),
  })
}

/** The file endpoint answers with a short-lived presigned URL. */
export function useBookFile(id: string) {
  return useMutation({
    mutationFn: () => getBookFile(id),
  })
}

/** Metadata-only lookup for display (format label); does not download bytes. */
export function useBookFileInfo(id: string) {
  return useQuery({
    queryKey: bookFileQueryKey(id),
    queryFn: ({ signal }) => getBookFile(id, signal),
  })
}

export function useCreateTag() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (payload: TagPayload) => createTag(payload),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: tagsQueryKey }),
  })
}

export function useUpdateTag() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: TagPayload }) =>
      updateTag(id, payload),
    onSuccess: () => {
      void invalidateBookLists(queryClient)
      return queryClient.invalidateQueries({ queryKey: tagsQueryKey })
    },
  })
}

export function useDeleteTag() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (id: string) => deleteTag(id),
    onSuccess: () => {
      // Books keep existing; their tag list changes.
      void invalidateBookLists(queryClient)
      return queryClient.invalidateQueries({ queryKey: tagsQueryKey })
    },
  })
}
