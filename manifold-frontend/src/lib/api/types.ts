/** Server DTOs, mirroring MVP-CONTRACT.md §6. */

export type AuthResponse = {
  accessToken: string
  refreshToken: string
  accessTokenExpiresAt: string
  refreshTokenExpiresAt: string
}

export type CurrentUser = {
  id: string
  email: string
  userName: string
}

export type Tag = {
  id: string
  name: string
  colorHex: string
}

export type Book = {
  id: string
  title: string
  authors: string[]
  isbn?: string | null
  /** Absent until BE-024 lands: render "unknown" rather than 0. */
  pageCount?: number | null
  coverUrl?: string | null
  tags: Tag[]
  userId: string
}

export type UploadedBook = {
  id: string
  title: string
  authors: string[]
  isbn?: string | null
  pageCount?: number | null
  coverUrl?: string | null
  tags: Tag[]
  userId: string
}

export type Paged<T> = {
  items: T[]
  page: number
  pageSize: number
  totalCount: number
  totalPages: number
  hasNextPage: boolean
}

export type BookFile = {
  url: string
  fileName: string
  contentType: string
  /** Absent when talking to an older backend build. */
  sizeBytes?: number
}

export type ReadingLocationType = "epub" | "pdf" | "fb2"
export type ReadingStatus = "reading" | "finished"

export type ReadingProgressDto = {
  locationType: ReadingLocationType
  locationVersion: number
  location: string
  percent: number
  status: ReadingStatus
  updatedAt: string
}

export type PutReadingProgressPayload = {
  locationType: ReadingLocationType
  locationVersion: 1
  location: string
  percent: number | null
  status: ReadingStatus
}

export type BookmarkDto = {
  id: string
  bookId: string
  locationType: ReadingLocationType
  locationVersion: number
  location: string
  createdAt: string
}

export type CreateBookmarkPayload = {
  locationType: ReadingLocationType
  locationVersion: 1
  location: string
}

export type BookNoteDto = {
  id: string
  bookId: string
  locationType: ReadingLocationType
  locationVersion: number
  location: string
  quote: string | null
  comment: string | null
  createdAt: string
  updatedAt: string
}

export type CreateBookNotePayload = {
  locationType: ReadingLocationType
  locationVersion: 1
  location: string
  quote: string | null
  comment: string | null
}

export type UpdateBookNotePayload = {
  quote: string | null
  comment: string | null
}

export type ContinueReadingItem = {
  id: string
  title: string
  authors: string[]
  coverUrl?: string | null
  percent: number
  updatedAt: string
}

export type BooksQuery = {
  page: number
  pageSize: number
  search?: string
  tagIds?: string[]
}

export type UpdateBookPayload = {
  title?: string | null
  authors?: string[] | null
  isbn?: string | null
  tagIds?: string[] | null
}

export type TagPayload = {
  name: string
  colorHex: string
}

export type ReadingVolumeStateName =
  | "pending"
  | "running"
  | "failed"
  | "ready"

export type ReadingVolume = {
  state: ReadingVolumeStateName
  wordCount?: number | null
  wordCountIsEstimated: boolean
  retryAfterSeconds?: number | null
}

export type ReadingPlanDateOverride = {
  date: string
  minutes: number
}

export type ReadingPlanConstraints = {
  startDate: string
  timeZone: string
  deadline?: string | null
  minutesByWeekday: number[]
  dateOverrides: ReadingPlanDateOverride[]
  wordsPerMinute: number
}

export type ReadingPlanDayStatus = "done" | "overdue" | "today" | "upcoming"

export type ReadingPlanPreviewDay = {
  date: string
  plannedMinutes: number
  plannedWords: number
  startWord: number
  endWord: number
  fromPercent: number
  toPercent: number
  status: ReadingPlanDayStatus
}

export type ReadingPlanPreview = {
  feasible: boolean
  reason?: "deadline" | "horizon" | string | null
  finishDate?: string | null
  projectedFinishDate?: string | null
  days: ReadingPlanPreviewDay[]
  totalMinutes: number
  totalWords: number
  shortfallMinutes?: number | null
  suggestedExtraMinutesPerDay?: number | null
  warnings: string[]
}

export type ReadingPlanDay = ReadingPlanPreviewDay & {
  remainingWords?: number | null
}

export type ReadingPlan = {
  id: string
  bookId: string
  status: "active" | "completed"
  startDate: string
  deadline?: string | null
  finishDate: string
  timeZone: string
  wordsPerMinute: number
  minutesByWeekday: number[]
  dateOverrides: ReadingPlanDateOverride[]
  wordCount: number
  wordCountIsEstimated: boolean
  currentPercent: number
  readWords: number
  today: string
  todayGoalWords: number
  todayRemainingWords: number
  days: ReadingPlanDay[]
  createdAt: string
  updatedAt: string
  completedAt?: string | null
}

export type TodayReadingPlanItem = {
  planId: string
  bookId: string
  title: string
  authors: string[]
  coverUrl?: string | null
  today: string
  timeZone: string
  startDate: string
  finishDate: string
  deadline?: string | null
  wordsPerMinute: number
  todayGoalWords: number
  todayRemainingWords: number
  todayGoalMinutes: number
  todayRemainingMinutes: number
}

export type TodayReadingPlans = {
  todayGoalWords: number
  todayRemainingWords: number
  todayGoalMinutes: number
  todayRemainingMinutes: number
  items: TodayReadingPlanItem[]
}

export type ReviewDto = {
  id: string
  bookId?: string | null
  bookTitle: string
  coverUrl?: string | null
  authorName: string
  content: string
  rating: number
  quotes: string[]
  quoteNoteIds: string[]
  likesCount: number
  isLikedByMe: boolean
  isMine: boolean
  createdAt: string
  updatedAt: string
}

export type ReviewLikeDto = {
  likesCount: number
  isLikedByMe: boolean
}

export type ReviewPayload = {
  content: string
  rating: number
  quoteNoteIds: string[]
}
