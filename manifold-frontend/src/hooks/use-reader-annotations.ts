import * as React from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import {
  createBookmark,
  createNote,
  deleteBookmark,
  deleteNote,
  getBookmarks,
  getNotes,
  updateNote,
} from "@/lib/api/annotations"
import type {
  BookmarkDto,
  BookNoteDto,
  CreateBookmarkPayload,
  CreateBookNotePayload,
  UpdateBookNotePayload,
} from "@/lib/api/types"

export const bookmarksQueryKey = (bookId: string) =>
  ["bookmarks", bookId] as const

export const bookNotesQueryKey = (bookId: string) =>
  ["book-notes", bookId] as const

export function useReaderAnnotations(bookId: string, enabled = true) {
  const queryClient = useQueryClient()

  const bookmarksQuery = useQuery({
    queryKey: bookmarksQueryKey(bookId),
    queryFn: ({ signal }) => getBookmarks(bookId, signal),
    enabled: Boolean(bookId) && enabled,
    retry: false,
  })

  const notesQuery = useQuery({
    queryKey: bookNotesQueryKey(bookId),
    queryFn: ({ signal }) => getNotes(bookId, signal),
    enabled: Boolean(bookId) && enabled,
    retry: false,
  })

  const addBookmarkMutation = useMutation({
    mutationFn: (payload: CreateBookmarkPayload) =>
      createBookmark(bookId, payload),
    onSuccess: (created) => {
      queryClient.setQueryData<BookmarkDto[]>(
        bookmarksQueryKey(bookId),
        (old) => {
          const current = old ?? []
          return current.some((bookmark) => bookmark.id === created.id)
            ? current
            : [...current, created]
        }
      )
    },
  })

  const removeBookmarkMutation = useMutation({
    mutationFn: (bookmarkId: string) => deleteBookmark(bookId, bookmarkId),
    onSuccess: (_, bookmarkId) => {
      queryClient.setQueryData<BookmarkDto[]>(
        bookmarksQueryKey(bookId),
        (old) => (old ?? []).filter((bookmark) => bookmark.id !== bookmarkId)
      )
    },
  })

  const addNoteMutation = useMutation({
    mutationFn: (payload: CreateBookNotePayload) => createNote(bookId, payload),
    onSuccess: (created) => {
      queryClient.setQueryData<BookNoteDto[]>(
        bookNotesQueryKey(bookId),
        (old) => {
          const current = old ?? []
          return current.some((note) => note.id === created.id)
            ? current
            : [...current, created]
        }
      )
    },
  })

  const updateNoteMutation = useMutation({
    mutationFn: (variables: { id: string; payload: UpdateBookNotePayload }) =>
      updateNote(bookId, variables.id, variables.payload),
    onSuccess: (updated) => {
      queryClient.setQueryData<BookNoteDto[]>(
        bookNotesQueryKey(bookId),
        (old) =>
          (old ?? []).map((note) => (note.id === updated.id ? updated : note))
      )
    },
  })

  const deleteNoteMutation = useMutation({
    mutationFn: (noteId: string) => deleteNote(bookId, noteId),
    onSuccess: (_, noteId) => {
      queryClient.setQueryData<BookNoteDto[]>(
        bookNotesQueryKey(bookId),
        (old) => (old ?? []).filter((note) => note.id !== noteId)
      )
    },
  })

  const bookmarks = bookmarksQuery.data ?? []
  const notes = notesQuery.data ?? []

  const addBookmark = React.useCallback(
    async (payload: CreateBookmarkPayload): Promise<BookmarkDto> =>
      addBookmarkMutation.mutateAsync(payload),
    [addBookmarkMutation]
  )

  const removeBookmark = React.useCallback(
    async (id: string): Promise<void> => {
      await removeBookmarkMutation.mutateAsync(id)
    },
    [removeBookmarkMutation]
  )

  const addNote = React.useCallback(
    async (payload: CreateBookNotePayload): Promise<BookNoteDto> =>
      addNoteMutation.mutateAsync(payload),
    [addNoteMutation]
  )

  const updateNoteById = React.useCallback(
    async (id: string, payload: UpdateBookNotePayload): Promise<BookNoteDto> =>
      updateNoteMutation.mutateAsync({ id, payload }),
    [updateNoteMutation]
  )

  const deleteNoteById = React.useCallback(
    async (id: string): Promise<void> => {
      await deleteNoteMutation.mutateAsync(id)
    },
    [deleteNoteMutation]
  )

  const retry = React.useCallback(() => {
    void bookmarksQuery.refetch()
    void notesQuery.refetch()
  }, [bookmarksQuery, notesQuery])

  return {
    bookmarks,
    notes,
    isLoading: bookmarksQuery.isPending || notesQuery.isPending,
    isError: bookmarksQuery.isError || notesQuery.isError,
    retry,
    isBookmarkPending:
      addBookmarkMutation.isPending || removeBookmarkMutation.isPending,
    isNoteSaving: addNoteMutation.isPending || updateNoteMutation.isPending,
    addBookmark,
    removeBookmark,
    addNote,
    updateNote: updateNoteById,
    deleteNote: deleteNoteById,
  }
}
