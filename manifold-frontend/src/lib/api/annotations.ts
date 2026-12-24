import { apiRequest } from "@/lib/api/client"
import type {
  BookmarkDto,
  BookNoteDto,
  CreateBookmarkPayload,
  CreateBookNotePayload,
  UpdateBookNotePayload,
} from "@/lib/api/types"

export function getBookmarks(
  bookId: string,
  signal?: AbortSignal
): Promise<BookmarkDto[]> {
  return apiRequest<BookmarkDto[]>(`/catalog/books/${bookId}/bookmarks`, {
    signal,
  })
}

export function createBookmark(
  bookId: string,
  payload: CreateBookmarkPayload
): Promise<BookmarkDto> {
  return apiRequest<BookmarkDto>(`/catalog/books/${bookId}/bookmarks`, {
    method: "POST",
    body: payload,
  })
}

export function deleteBookmark(
  bookId: string,
  bookmarkId: string,
  signal?: AbortSignal
): Promise<void> {
  return apiRequest<void>(
    `/catalog/books/${bookId}/bookmarks/${bookmarkId}`,
    { method: "DELETE", signal }
  )
}

export function getNotes(
  bookId: string,
  signal?: AbortSignal
): Promise<BookNoteDto[]> {
  return apiRequest<BookNoteDto[]>(`/catalog/books/${bookId}/notes`, {
    signal,
  })
}

export function createNote(
  bookId: string,
  payload: CreateBookNotePayload
): Promise<BookNoteDto> {
  return apiRequest<BookNoteDto>(`/catalog/books/${bookId}/notes`, {
    method: "POST",
    body: payload,
  })
}

export function updateNote(
  bookId: string,
  noteId: string,
  payload: UpdateBookNotePayload
): Promise<BookNoteDto> {
  return apiRequest<BookNoteDto>(
    `/catalog/books/${bookId}/notes/${noteId}`,
    { method: "PUT", body: payload }
  )
}

export function deleteNote(
  bookId: string,
  noteId: string,
  signal?: AbortSignal
): Promise<void> {
  return apiRequest<void>(`/catalog/books/${bookId}/notes/${noteId}`, {
    method: "DELETE",
    signal,
  })
}
