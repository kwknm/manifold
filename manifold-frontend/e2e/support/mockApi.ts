import type { Page, Route } from "@playwright/test"

import type { BookFixture } from "../fixtures"
import { localDateInTimeZone } from "../../src/lib/reading-plan-format"

export type MockBook = BookFixture & {
  id: string
  title: string
  authors: string[]
}

export type MockBookmark = {
  id: string
  bookId: string
  locationType: "epub" | "pdf" | "fb2"
  locationVersion: number
  location: string
  createdAt: string
}

export type MockBookNote = {
  id: string
  bookId: string
  locationType: "epub" | "pdf" | "fb2"
  locationVersion: number
  location: string
  quote: string | null
  comment: string | null
  createdAt: string
  updatedAt: string
}

export type MockReviewRecord = {
  id: string
  bookId: string
  ownerUserId?: string
  authorName: string
  content: string
  rating: number
  quoteNoteIds: string[]
  foreignQuoteTexts?: string[]
  bookTitleOverride?: string
  coverUrlOverride?: string | null
  createdAt: string
  updatedAt: string
  likesByUserIds: string[]
}

export type StoredServerProgress = {
  locationType: "epub" | "pdf" | "fb2"
  locationVersion: number
  location: string
  percent: number
  status: "reading" | "finished"
  updatedAt: string
}

type MockPlanConstraints = {
  startDate: string
  timeZone: string
  deadline?: string | null
  minutesByWeekday: number[]
  dateOverrides: Array<{ date: string; minutes: number }>
  wordsPerMinute: number
}

type MockPlanDay = {
  date: string
  plannedMinutes: number
  plannedWords: number
  startWord: number
  endWord: number
  fromPercent: number
  toPercent: number
  status: "done" | "overdue" | "today" | "upcoming"
}

type MockPlan = MockPlanConstraints & {
  id: string
  bookId: string
  status: "active" | "completed"
  deadline: string | null
  finishDate: string
  wordCount: number
  wordCountIsEstimated: boolean
  currentPercent: number
  readWords: number
  today: string
  todayGoalWords: number
  todayRemainingWords: number
  days: MockPlanDay[]
  createdAt: string
  updatedAt: string
  completedAt: string | null
}

type MockTodayPlanItem = {
  planId: string
  bookId: string
  title: string
  authors: string[]
  coverUrl: null
  today: string
  timeZone: string
  startDate: string
  finishDate: string
  deadline: string | null
  wordsPerMinute: number
  todayGoalWords: number
  todayRemainingWords: number
  todayGoalMinutes: number
  todayRemainingMinutes: number
}

const addDays = (date: string, days: number) => {
  const [year, month, day] = date.split("-").map(Number)
  const value = new Date(Date.UTC(year, month - 1, day + days))
  return value.toISOString().slice(0, 10)
}

const buildMockPlan = (
  bookId: string,
  constraints: MockPlanConstraints,
  currentPercent: number,
  isFinished: boolean
): MockPlan => {
  const wordCount = 12000
  const today = new Date().toISOString().slice(0, 10)
  const readWords = isFinished
    ? wordCount
    : Math.min(wordCount, Math.floor((wordCount * currentPercent) / 100))
  const days: MockPlanDay[] = []
  let remaining = wordCount - readWords
  let boundary = readWords
  let cursor = constraints.startDate
  const deadline = constraints.deadline ?? null

  while (remaining > 0 && days.length < 365 && cursor <= addDays(today, 364)) {
    if (deadline && cursor > deadline) {
      break
    }
    const weekdayIndex =
      (new Date(`${cursor}T12:00:00.000Z`).getUTCDay() + 6) % 7
    const override = constraints.dateOverrides.find(
      (item) => item.date === cursor
    )
    const minutes = override?.minutes ?? constraints.minutesByWeekday[weekdayIndex]
    if (minutes > 0) {
      const plannedWords = Math.min(
        minutes * constraints.wordsPerMinute,
        remaining
      )
      const plannedMinutes = Math.ceil(plannedWords / constraints.wordsPerMinute)
      const endWord = boundary + plannedWords
      const status: MockPlanDay["status"] =
        isFinished || readWords >= endWord
          ? "done"
          : cursor < today
            ? "overdue"
            : cursor === today
              ? "today"
              : "upcoming"
      days.push({
        date: cursor,
        plannedMinutes,
        plannedWords,
        startWord: boundary,
        endWord,
        fromPercent: Math.round((boundary * 10000) / wordCount) / 100,
        toPercent: Math.round((endWord * 10000) / wordCount) / 100,
        status,
      })
      boundary = endWord
      remaining -= plannedWords
    }
    cursor = addDays(cursor, 1)
  }

  const finishDate = days.at(-1)?.date ?? constraints.startDate
  const todayDay = days.find((day) => day.date === today)
  const timestamp = new Date().toISOString()

  return {
    id: `plan-${bookId}`,
    bookId,
    status: "active",
    ...constraints,
    deadline,
    finishDate,
    wordCount,
    wordCountIsEstimated: false,
    currentPercent,
    readWords,
    today,
    todayGoalWords: todayDay?.plannedWords ?? 0,
    todayRemainingWords: todayDay
      ? Math.max(0, todayDay.endWord - readWords)
      : 0,
    days,
    createdAt: timestamp,
    updatedAt: timestamp,
    completedAt: null,
  }
}

export type MockApiState = {
  books: Map<string, MockBook>
  progress: Map<string, StoredServerProgress>
  readingPlans: Map<string, MockPlan>
  putBodies: Array<{
    bookId: string
    payload: {
      locationType: string
      locationVersion: number
      location: string
      percent: number | null
      status: string
    }
  }>
  bookmarks: Map<string, MockBookmark[]>
  bookNotes: Map<string, MockBookNote[]>
  reviews: MockReviewRecord[]
  refreshCount: number
  storageRequests: string[]
}

const USER = {
  id: "11111111-1111-1111-1111-111111111111",
  email: "reader@example.com",
  userName: "reader",
}

const json = async (route: Route, status: number, body: unknown) => {
  await route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(body),
  })
}

const isAuthorized = (route: Route) =>
  route.request().headers()["authorization"] === "Bearer access-1"

export async function installMockApi(
  page: Page,
  books: MockBook[]
): Promise<MockApiState> {
  const state: MockApiState = {
    books: new Map(books.map((book) => [book.id, book])),
    progress: new Map(),
    readingPlans: new Map(),
    putBodies: [],
    bookmarks: new Map(),
    bookNotes: new Map(),
    reviews: [],
    refreshCount: 0,
    storageRequests: [],
  }

  let timestampCounter = 0
  let entitySeq = 0
  const nextTimestamp = () =>
    new Date(Date.UTC(2026, 11, 23, 12, 0, timestampCounter++)).toISOString()

  await page.route("**/api/auth/**", async (route) => {
    const path = new URL(route.request().url()).pathname

    if (path.endsWith("/auth/refresh")) {
      state.refreshCount += 1
      await json(route, 200, {
        accessToken: "access-1",
        refreshToken: "refresh-1",
        accessTokenExpiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
        refreshTokenExpiresAt: new Date(
          Date.now() + 30 * 24 * 3600_000
        ).toISOString(),
      })
      return
    }

    if (path.endsWith("/auth/me")) {
      if (!isAuthorized(route)) {
        await json(route, 401, { title: "expired" })
        return
      }
      await json(route, 200, USER)
      return
    }

    await json(route, 404, { title: "not found" })
  })

  await page.route("**/api/catalog/**", async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname

    if (!isAuthorized(route)) {
      await json(route, 401, { title: "expired" })
      return
    }

    const locationErrors = (body: Record<string, unknown>) => {
      const errors: Record<string, string[]> = {}
      if (
        body.locationType !== "epub" &&
        body.locationType !== "pdf" &&
        body.locationType !== "fb2"
      ) {
        errors.LocationType = ["LocationType must be epub, pdf or fb2."]
      }
      if (body.locationVersion !== 1) {
        errors.LocationVersion = ["LocationVersion must be 1."]
      }
      if (
        typeof body.location !== "string" ||
        body.location.trim().length === 0 ||
        body.location.length > 2048
      ) {
        errors.Location = ["Location is invalid."]
      }
      return errors
    }

    const noteTextErrors = (
      body: Record<string, unknown>,
      errors: Record<string, string[]>
    ) => {
      const quote = body.quote
      const comment = body.comment
      if (quote !== null && quote !== undefined) {
        if (typeof quote !== "string" || quote.length > 4000) {
          errors.Quote = ["Quote must be at most 4000 characters."]
        }
      }
      if (comment !== null && comment !== undefined) {
        if (typeof comment !== "string" || comment.length > 4000) {
          errors.Comment = ["Comment must be at most 4000 characters."]
        }
      }
      const q =
        typeof quote === "string" && quote.trim().length > 0
          ? quote.trim()
          : null
      const c =
        typeof comment === "string" && comment.trim().length > 0
          ? comment.trim()
          : null
      if (!q && !c && !errors.Comment) {
        errors.Comment = ["Either quote or comment must be provided."]
      }
      return { quote: q, comment: c, errors }
    }

    const bookmarkListMatch = /\/books\/([^/]+)\/bookmarks$/.exec(path)
    if (bookmarkListMatch) {
      const bookId = bookmarkListMatch[1]
      if (!state.books.has(bookId)) {
        await json(route, 404, { title: "Book not found" })
        return
      }
      const method = request.method()
      if (method === "GET") {
        await json(route, 200, [...(state.bookmarks.get(bookId) ?? [])])
        return
      }
      if (method === "POST") {
        const body = request.postDataJSON() as Record<string, unknown>
        const errors = locationErrors(body)
        if (Object.keys(errors).length > 0) {
          await json(route, 400, {
            title: "One or more validation errors occurred.",
            status: 400,
            errors,
          })
          return
        }
        const existing = (state.bookmarks.get(bookId) ?? []).find(
          (bookmark) =>
            bookmark.location === body.location &&
            bookmark.locationType === body.locationType
        )
        if (existing) {
          await json(route, 200, existing)
          return
        }
        const created: MockBookmark = {
          id: `bookmark-${++entitySeq}`,
          bookId,
          locationType: body.locationType as MockBookmark["locationType"],
          locationVersion: body.locationVersion as number,
          location: body.location as string,
          createdAt: nextTimestamp(),
        }
        state.bookmarks.set(bookId, [
          ...(state.bookmarks.get(bookId) ?? []),
          created,
        ])
        await json(route, 201, created)
        return
      }
    }

    const bookmarkItemMatch = /\/books\/([^/]+)\/bookmarks\/([^/]+)$/.exec(
      path
    )
    if (bookmarkItemMatch && request.method() === "DELETE") {
      const bookId = bookmarkItemMatch[1]
      const bookmarkId = bookmarkItemMatch[2]
      if (!state.books.has(bookId)) {
        await json(route, 404, { title: "Book not found" })
        return
      }
      const list = state.bookmarks.get(bookId) ?? []
      const index = list.findIndex((bookmark) => bookmark.id === bookmarkId)
      if (index < 0) {
        await json(route, 404, { title: "Bookmark not found" })
        return
      }
      list.splice(index, 1)
      state.bookmarks.set(bookId, list)
      await route.fulfill({ status: 204, body: "" })
      return
    }

    const noteListMatch = /\/books\/([^/]+)\/notes$/.exec(path)
    if (noteListMatch) {
      const bookId = noteListMatch[1]
      if (!state.books.has(bookId)) {
        await json(route, 404, { title: "Book not found" })
        return
      }
      const method = request.method()
      if (method === "GET") {
        await json(route, 200, [...(state.bookNotes.get(bookId) ?? [])])
        return
      }
      if (method === "POST") {
        const body = request.postDataJSON() as Record<string, unknown>
        const errors = locationErrors(body)
        const text = noteTextErrors(body, errors)
        if (Object.keys(text.errors).length > 0) {
          await json(route, 400, {
            title: "One or more validation errors occurred.",
            status: 400,
            errors: text.errors,
          })
          return
        }
        const timestamp = nextTimestamp()
        const created: MockBookNote = {
          id: `note-${++entitySeq}`,
          bookId,
          locationType: body.locationType as MockBookNote["locationType"],
          locationVersion: body.locationVersion as number,
          location: body.location as string,
          quote: text.quote,
          comment: text.comment,
          createdAt: timestamp,
          updatedAt: timestamp,
        }
        state.bookNotes.set(bookId, [
          ...(state.bookNotes.get(bookId) ?? []),
          created,
        ])
        await json(route, 201, created)
        return
      }
    }

    const noteItemMatch = /\/books\/([^/]+)\/notes\/([^/]+)$/.exec(path)
    if (noteItemMatch) {
      const bookId = noteItemMatch[1]
      const noteId = noteItemMatch[2]
      if (!state.books.has(bookId)) {
        await json(route, 404, { title: "Book not found" })
        return
      }
      const list = state.bookNotes.get(bookId) ?? []
      const index = list.findIndex((note) => note.id === noteId)
      if (index < 0) {
        await json(route, 404, { title: "Note not found" })
        return
      }
      if (request.method() === "PUT") {
        const body = request.postDataJSON() as Record<string, unknown>
        const text = noteTextErrors(body, {})
        if (Object.keys(text.errors).length > 0) {
          await json(route, 400, {
            title: "One or more validation errors occurred.",
            status: 400,
            errors: text.errors,
          })
          return
        }
        const updated: MockBookNote = {
          ...list[index],
          quote: text.quote,
          comment: text.comment,
          updatedAt: nextTimestamp(),
        }
        list[index] = updated
        state.bookNotes.set(bookId, list)
        await json(route, 200, updated)
        return
      }
      if (request.method() === "DELETE") {
        list.splice(index, 1)
        state.bookNotes.set(bookId, list)
        await route.fulfill({ status: 204, body: "" })
        return
      }
    }

    const reviewRatingValid = (rating: unknown): rating is number =>
      typeof rating === "number" &&
      rating >= 0.5 &&
      rating <= 5 &&
      (rating * 2) % 1 === 0

    const reviewValidationErrors = (body: Record<string, unknown>) => {
      const errors: Record<string, string[]> = {}
      const content = body.content
      if (
        typeof content !== "string" ||
        content.length === 0 ||
        content.length > 4000 ||
        content.trim().length === 0
      ) {
        errors.Content = ["Content must not be empty or whitespace."]
      }
      if (!reviewRatingValid(body.rating)) {
        errors.Rating = ["Rating must be between 0.5 and 5 in steps of 0.5."]
      }
      return {
        errors,
        content: typeof content === "string" ? content.trim() : "",
        rating: typeof body.rating === "number" ? body.rating : 0,
      }
    }

    const resolveReviewQuoteIds = (bookId: string, raw: unknown) => {
      const requested = Array.isArray(raw)
        ? raw.filter((value): value is string => typeof value === "string")
        : []
      const unique = Array.from(new Set(requested))
      const notes = state.bookNotes.get(bookId) ?? []
      const byId = new Map(notes.map((note) => [note.id, note]))
      const ids = unique.filter((id) => {
        const note = byId.get(id)
        return (
          note !== undefined &&
          typeof note.quote === "string" &&
          note.quote.trim() !== ""
        )
      })
      return { ids, invalid: ids.length !== unique.length }
    }

    const toMockReviewDto = (record: MockReviewRecord) => {
      const isMine = (record.ownerUserId ?? USER.id) === USER.id
      let bookTitle: string
      let coverUrl: string | null
      let quotes: string[]
      let quoteNoteIds: string[]

      if (isMine) {
        const notes = state.bookNotes.get(record.bookId) ?? []
        const byId = new Map(notes.map((note) => [note.id, note]))
        const resolvedIds = record.quoteNoteIds.filter((id) => {
          const note = byId.get(id)
          return (
            note !== undefined &&
            typeof note.quote === "string" &&
            note.quote.trim() !== ""
          )
        })
        quoteNoteIds = resolvedIds
        quotes = resolvedIds.map((id) => byId.get(id)!.quote ?? "")
        bookTitle = state.books.get(record.bookId)?.title ?? ""
        coverUrl = record.coverUrlOverride ?? null
      } else {
        quotes = record.foreignQuoteTexts ?? []
        quoteNoteIds = []
        bookTitle = record.bookTitleOverride ?? ""
        coverUrl = record.coverUrlOverride ?? null
      }

      return {
        id: record.id,
        bookId: isMine ? record.bookId : null,
        bookTitle,
        coverUrl,
        authorName: record.authorName,
        content: record.content,
        rating: record.rating,
        quotes,
        quoteNoteIds,
        likesCount: record.likesByUserIds.length,
        isLikedByMe: record.likesByUserIds.includes(USER.id),
        isMine,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
      }
    }

    if (/\/reviews$/.test(path) && request.method() === "GET") {
      const pageRaw = Number(url.searchParams.get("page") ?? 1)
      const pageSizeRaw = Number(url.searchParams.get("pageSize") ?? 20)
      const pageNum = Math.min(
        10_000,
        Math.max(1, Number.isFinite(pageRaw) ? Math.trunc(pageRaw) : 1)
      )
      const pageSize = Math.min(
        100,
        Math.max(1, Number.isFinite(pageSizeRaw) ? Math.trunc(pageSizeRaw) : 20)
      )
      const sorted = [...state.reviews].sort((a, b) => {
        if (a.createdAt !== b.createdAt) {
          return a.createdAt < b.createdAt ? 1 : -1
        }
        if (a.id === b.id) {
          return 0
        }
        return a.id < b.id ? 1 : -1
      })
      const totalCount = sorted.length
      const start = (pageNum - 1) * pageSize
      const items = sorted
        .slice(start, start + pageSize)
        .map(toMockReviewDto)
      await json(route, 200, {
        items,
        page: pageNum,
        pageSize,
        totalCount,
        totalPages: Math.ceil(totalCount / pageSize),
        hasNextPage: pageNum * pageSize < totalCount,
      })
      return
    }

    const reviewForBookMatch = /\/books\/([^/]+)\/review$/.exec(path)
    if (reviewForBookMatch) {
      const bookId = reviewForBookMatch[1]
      const method = request.method()

      if (!state.books.has(bookId)) {
        await json(route, 404, {
          title: "Book not found",
          status: 404,
          code: "Book.NotFound",
          detail: "Book not found.",
        })
        return
      }

      if (method === "GET") {
        const own = state.reviews.find(
          (record) =>
            record.bookId === bookId &&
            (record.ownerUserId ?? USER.id) === USER.id
        )
        if (!own) {
          await route.fulfill({ status: 204, body: "" })
          return
        }
        await json(route, 200, toMockReviewDto(own))
        return
      }

      if (method === "POST") {
        const exists = state.reviews.some(
          (record) =>
            record.bookId === bookId &&
            (record.ownerUserId ?? USER.id) === USER.id
        )
        if (exists) {
          await json(route, 409, {
            title: "Conflict",
            status: 409,
            code: "Review.AlreadyExists",
            detail: "A review for this book already exists.",
          })
          return
        }

        const body = request.postDataJSON() as Record<string, unknown>
        const validation = reviewValidationErrors(body)
        if (Object.keys(validation.errors).length > 0) {
          await json(route, 400, {
            title: "One or more validation errors occurred.",
            status: 400,
            errors: validation.errors,
          })
          return
        }

        const quotes = resolveReviewQuoteIds(bookId, body.quoteNoteIds)
        if (quotes.invalid) {
          await json(route, 400, {
            title: "Review.InvalidQuotes",
            status: 400,
            code: "Review.InvalidQuotes",
            detail:
              "One or more quotes were not found in this book or do not contain a quote.",
          })
          return
        }

        const timestamp = nextTimestamp()
        const created: MockReviewRecord = {
          id: `review-${++entitySeq}`,
          bookId,
          ownerUserId: USER.id,
          authorName: USER.userName,
          content: validation.content,
          rating: validation.rating,
          quoteNoteIds: quotes.ids,
          createdAt: timestamp,
          updatedAt: timestamp,
          likesByUserIds: [],
        }
        state.reviews.push(created)
        await json(route, 201, toMockReviewDto(created))
        return
      }
    }

    const reviewLikeMatch = /\/reviews\/([^/]+)\/like$/.exec(path)
    if (reviewLikeMatch) {
      const reviewId = reviewLikeMatch[1]
      const record = state.reviews.find((item) => item.id === reviewId)
      if (!record) {
        await json(route, 404, {
          title: "Review.NotFound",
          status: 404,
          code: "Review.NotFound",
          detail: "Review not found.",
        })
        return
      }

      if (request.method() === "PUT") {
        if (!record.likesByUserIds.includes(USER.id)) {
          record.likesByUserIds.push(USER.id)
        }
        await json(route, 200, {
          likesCount: record.likesByUserIds.length,
          isLikedByMe: true,
        })
        return
      }

      if (request.method() === "DELETE") {
        record.likesByUserIds = record.likesByUserIds.filter(
          (userId) => userId !== USER.id
        )
        await json(route, 200, {
          likesCount: record.likesByUserIds.length,
          isLikedByMe: false,
        })
        return
      }
    }

    const reviewItemMatch = /\/reviews\/([^/]+)$/.exec(path)
    if (reviewItemMatch) {
      const reviewId = reviewItemMatch[1]
      const index = state.reviews.findIndex(
        (record) =>
          record.id === reviewId &&
          (record.ownerUserId ?? USER.id) === USER.id
      )

      if (index < 0) {
        await json(route, 404, {
          title: "Review.NotFound",
          status: 404,
          code: "Review.NotFound",
          detail: "Review not found.",
        })
        return
      }

      if (request.method() === "PUT") {
        const body = request.postDataJSON() as Record<string, unknown>
        const validation = reviewValidationErrors(body)
        if (Object.keys(validation.errors).length > 0) {
          await json(route, 400, {
            title: "One or more validation errors occurred.",
            status: 400,
            errors: validation.errors,
          })
          return
        }

        const record = state.reviews[index]
        const quotes = resolveReviewQuoteIds(record.bookId, body.quoteNoteIds)
        if (quotes.invalid) {
          await json(route, 400, {
            title: "Review.InvalidQuotes",
            status: 400,
            code: "Review.InvalidQuotes",
            detail:
              "One or more quotes were not found in this book or do not contain a quote.",
          })
          return
        }

        const updated: MockReviewRecord = {
          ...record,
          content: validation.content,
          rating: validation.rating,
          quoteNoteIds: quotes.ids,
          updatedAt: nextTimestamp(),
        }
        state.reviews[index] = updated
        await json(route, 200, toMockReviewDto(updated))
        return
      }

      if (request.method() === "DELETE") {
        state.reviews.splice(index, 1)
        await route.fulfill({ status: 204, body: "" })
        return
      }
    }

    if (path.endsWith("/books/continue-reading")) {
      const items = Array.from(state.progress.entries())
        .filter(([, progress]) => progress.status === "reading")
        .map(([bookId, progress]) => {
          const book = state.books.get(bookId)
          if (!book) {
            return null
          }
          return {
            id: book.id,
            title: book.title,
            authors: book.authors,
            coverUrl: null,
            percent: progress.percent,
            updatedAt: progress.updatedAt,
          }
        })
        .filter((item) => item !== null)
      await json(route, 200, items)
      return
    }

    if (path.endsWith("/books/plans/today")) {
      const items: MockTodayPlanItem[] = []

      for (const plan of state.readingPlans.values()) {
        if (plan.status !== "active") {
          continue
        }

        const book = state.books.get(plan.bookId)
        if (!book) {
          continue
        }

        const today = localDateInTimeZone(plan.timeZone)
        const progress = state.progress.get(plan.bookId)
        const readWords =
          progress?.status === "finished"
            ? plan.wordCount
            : Math.min(
                plan.wordCount,
                Math.max(
                  0,
                  Math.floor((plan.wordCount * (progress?.percent ?? 0)) / 100)
                )
              )

        if (progress?.status === "finished" || readWords >= plan.wordCount) {
          plan.status = "completed"
          plan.completedAt = new Date().toISOString()
          continue
        }

        const todayDay = plan.days.find((day) => day.date === today)
        const todayGoalWords = todayDay?.plannedWords ?? 0
        const todayRemainingWords = todayDay
          ? Math.max(0, todayDay.endWord - Math.min(readWords, plan.wordCount))
          : 0
        const todayGoalMinutes = todayDay?.plannedMinutes ?? 0
        const todayRemainingMinutes = Math.ceil(
          todayRemainingWords / Math.max(1, plan.wordsPerMinute)
        )

        items.push({
          planId: plan.id,
          bookId: plan.bookId,
          title: book.title,
          authors: book.authors,
          coverUrl: null,
          today,
          timeZone: plan.timeZone,
          startDate: plan.startDate,
          finishDate: plan.finishDate,
          deadline: plan.deadline,
          wordsPerMinute: plan.wordsPerMinute,
          todayGoalWords,
          todayRemainingWords,
          todayGoalMinutes,
          todayRemainingMinutes,
        })
      }

      items.sort((a, b) => {
        if (a.finishDate !== b.finishDate) {
          return a.finishDate < b.finishDate ? -1 : 1
        }
        if (a.title !== b.title) {
          return a.title < b.title ? -1 : 1
        }
        if (a.bookId === b.bookId) {
          return 0
        }
        return a.bookId < b.bookId ? -1 : 1
      })

      await json(route, 200, {
        todayGoalWords: items.reduce(
          (sum, item) => sum + item.todayGoalWords,
          0
        ),
        todayRemainingWords: items.reduce(
          (sum, item) => sum + item.todayRemainingWords,
          0
        ),
        todayGoalMinutes: items.reduce(
          (sum, item) => sum + item.todayGoalMinutes,
          0
        ),
        todayRemainingMinutes: items.reduce(
          (sum, item) => sum + item.todayRemainingMinutes,
          0
        ),
        items,
      })
      return
    }

    if (path.endsWith("/books/my")) {
      const items = Array.from(state.books.values()).map((book) => ({
        id: book.id,
        title: book.title,
        authors: book.authors,
        isbn: null,
        coverUrl: null,
        tags: [],
        userId: USER.id,
      }))
      await json(route, 200, {
        items,
        page: 1,
        pageSize: 20,
        totalCount: items.length,
        totalPages: 1,
        hasNextPage: false,
      })
      return
    }

    const volumeMatch = /\/books\/([^/]+)\/reading-volume$/.exec(path)
    if (volumeMatch) {
      const book = state.books.get(volumeMatch[1])
      if (!book) {
        await json(route, 404, { title: "Book not found" })
        return
      }
      await json(route, 200, {
        state: "ready",
        wordCount: 12000,
        wordCountIsEstimated: false,
        retryAfterSeconds: null,
      })
      return
    }

    const previewMatch = /\/books\/([^/]+)\/plan\/preview$/.exec(path)
    if (previewMatch && request.method() === "POST") {
      const bookId = previewMatch[1]
      const constraints = request.postDataJSON() as MockPlanConstraints
      const progress = state.progress.get(bookId)
      const plan = buildMockPlan(
        bookId,
        constraints,
        progress?.percent ?? 0,
        progress?.status === "finished"
      )
      const shortfall = Math.max(
        0,
        constraints.deadline && plan.finishDate > constraints.deadline
          ? plan.wordCount / constraints.wordsPerMinute
          : 0
      )
      await json(route, 200, {
        feasible: shortfall === 0,
        reason: shortfall > 0 ? "deadline" : null,
        finishDate: shortfall === 0 ? plan.finishDate : null,
        projectedFinishDate: shortfall > 0 ? plan.finishDate : null,
        days: plan.days,
        totalMinutes: plan.days.reduce((sum, day) => sum + day.plannedMinutes, 0),
        totalWords: plan.days.reduce((sum, day) => sum + day.plannedWords, 0),
        shortfallMinutes: shortfall > 0 ? Math.ceil(shortfall) : null,
        suggestedExtraMinutesPerDay: shortfall > 0 ? 10 : null,
        warnings: [],
      })
      return
    }

    const recalcMatch = /\/books\/([^/]+)\/plan\/recalculate$/.exec(path)
    if (recalcMatch && request.method() === "POST") {
      const bookId = recalcMatch[1]
      const existing = state.readingPlans.get(bookId)
      if (!existing) {
        await json(route, 404, { title: "Plan not found" })
        return
      }
      const progress = state.progress.get(bookId)
      const updated = buildMockPlan(
        bookId,
        existing,
        progress?.percent ?? 0,
        progress?.status === "finished"
      )
      state.readingPlans.set(bookId, updated)
      await json(route, 200, updated)
      return
    }

    const planMatch = /\/books\/([^/]+)\/plan$/.exec(path)
    if (planMatch) {
      const bookId = planMatch[1]

      if (request.method() === "GET") {
        const plan = state.readingPlans.get(bookId)
        if (!plan) {
          await route.fulfill({ status: 204, body: "" })
          return
        }
        await json(route, 200, plan)
        return
      }

      if (request.method() === "PUT") {
        const constraints = request.postDataJSON() as MockPlanConstraints
        const progress = state.progress.get(bookId)
        const plan = buildMockPlan(
          bookId,
          constraints,
          progress?.percent ?? 0,
          progress?.status === "finished"
        )
        state.readingPlans.set(bookId, plan)
        await json(route, 200, plan)
        return
      }

      if (request.method() === "DELETE") {
        state.readingPlans.delete(bookId)
        await route.fulfill({ status: 204, body: "" })
        return
      }
    }

    const progressMatch = /\/books\/([^/]+)\/progress$/.exec(path)
    if (progressMatch) {
      const bookId = progressMatch[1]
      const method = request.method()

      if (method === "GET") {
        const progress = state.progress.get(bookId)
        if (!progress) {
          await route.fulfill({ status: 204, body: "" })
          return
        }
        await json(route, 200, progress)
        return
      }

      if (method === "PUT") {
        const payload = request.postDataJSON() as MockApiState["putBodies"][number]["payload"]
        state.putBodies.push({ bookId, payload })
        const stored: StoredServerProgress = {
          locationType: payload.locationType as StoredServerProgress["locationType"],
          locationVersion: payload.locationVersion,
          location: payload.location,
          percent: payload.percent ?? state.progress.get(bookId)?.percent ?? 0,
          status: payload.status as StoredServerProgress["status"],
          updatedAt: nextTimestamp(),
        }
        state.progress.set(bookId, stored)
        await json(route, 200, stored)
        return
      }

      if (method === "DELETE") {
        state.progress.delete(bookId)
        await route.fulfill({ status: 204, body: "" })
        return
      }
    }

    const fileMatch = /\/books\/([^/]+)\/file$/.exec(path)
    if (fileMatch) {
      const book = state.books.get(fileMatch[1])
      if (!book) {
        await json(route, 404, { title: "Book not found" })
        return
      }
      await json(route, 200, {
        url: `http://localhost:8333/books/${book.id}/${book.fileName}?X-Amz-Signature=mock`,
        fileName: book.fileName,
        contentType: book.contentType,
        sizeBytes: book.bytes.byteLength,
      })
      return
    }

    const bookMatch = /\/books\/([^/]+)$/.exec(path)
    if (bookMatch) {
      const book = state.books.get(bookMatch[1])
      if (!book) {
        await json(route, 404, { title: "Book not found" })
        return
      }
      await json(route, 200, {
        id: book.id,
        title: book.title,
        authors: book.authors,
        isbn: null,
        coverUrl: null,
        tags: [],
        userId: USER.id,
      })
      return
    }

    await json(route, 404, { title: "not found" })
  })

  await page.route("http://localhost:8333/**", async (route) => {
    const request = route.request()
    state.storageRequests.push(request.url())
    const headers = {
      "Access-Control-Allow-Origin": "http://localhost:4173",
      "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
      "Access-Control-Allow-Headers": "Range, Content-Type",
      "Access-Control-Expose-Headers": "Content-Length, ETag",
    }

    if (request.method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers, body: "" })
      return
    }

    const path = new URL(request.url()).pathname
    const match = /\/books\/([^/]+)\//.exec(path)
    const book = match ? state.books.get(match[1]) : undefined

    if (!book) {
      await route.fulfill({
        status: 404,
        headers,
        contentType: "text/plain",
        body: "not found",
      })
      return
    }

    await route.fulfill({
      status: 200,
      headers: {
        ...headers,
        "Content-Type": book.contentType,
        "Content-Length": String(book.bytes.byteLength),
        "Accept-Ranges": "bytes",
      },
      body: Buffer.from(book.bytes),
    })
  })

  await page.addInitScript(() => {
    localStorage.setItem("manifold:refresh-token", "refresh-1")
  })

  return state
}
