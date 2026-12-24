import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { ReadingPlanForm } from "@/components/reading-plan/reading-plan-form"
import {
  getReadingVolume,
  previewReadingPlan,
  saveReadingPlan,
} from "@/lib/api/reading-plan"
import type { ReadingPlan, ReadingPlanPreview } from "@/lib/api/types"

vi.mock("@/lib/api/reading-plan", () => ({
  getReadingVolume: vi.fn(),
  previewReadingPlan: vi.fn(),
  saveReadingPlan: vi.fn(),
  recalculateReadingPlan: vi.fn(),
  deleteReadingPlan: vi.fn(),
}))

const feasiblePreview: ReadingPlanPreview = {
  feasible: true,
  reason: null,
  finishDate: "2027-01-10",
  projectedFinishDate: null,
  days: [
    {
      date: "2026-12-23",
      plannedMinutes: 30,
      plannedWords: 6000,
      startWord: 0,
      endWord: 6000,
      fromPercent: 0,
      toPercent: 60,
      status: "today",
    },
  ],
  totalMinutes: 30,
  totalWords: 6000,
  shortfallMinutes: null,
  suggestedExtraMinutesPerDay: null,
  warnings: [],
}

const savedPlan = {
  id: "plan-1",
  bookId: "book-1",
  status: "active",
  startDate: "2026-12-23",
  deadline: null,
  finishDate: "2027-01-10",
  timeZone: "UTC",
  wordsPerMinute: 200,
  minutesByWeekday: [30, 30, 30, 30, 30, 60, 60],
  dateOverrides: [],
  wordCount: 10000,
  wordCountIsEstimated: false,
  currentPercent: 0,
  readWords: 0,
  today: "2026-12-23",
  todayGoalWords: 6000,
  todayRemainingWords: 6000,
  days: [],
  createdAt: "2026-12-23T00:00:00Z",
  updatedAt: "2026-12-23T00:00:00Z",
  completedAt: null,
} satisfies ReadingPlan

function renderForm(onSaved = vi.fn()) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })

  render(
    <QueryClientProvider client={queryClient}>
      <ReadingPlanForm bookId="book-1" onSaved={onSaved} />
    </QueryClientProvider>
  )

  return { onSaved }
}

describe("ReadingPlanForm", () => {
  beforeEach(() => {
    vi.mocked(getReadingVolume).mockReset()
    vi.mocked(previewReadingPlan).mockReset()
    vi.mocked(saveReadingPlan).mockReset()
  })

  it("shows volume loading state and disables preview while pending", async () => {
    vi.mocked(getReadingVolume).mockResolvedValue({
      state: "pending",
      wordCount: null,
      wordCountIsEstimated: false,
      retryAfterSeconds: 2,
    })

    renderForm()

    await screen.findByText(/Determining book volume/)
    expect(screen.getByRole("button", { name: "Preview" })).toBeDisabled()
  })

  it("shows failed volume state with retry timer and disables preview", async () => {
    vi.mocked(getReadingVolume).mockResolvedValue({
      state: "failed",
      wordCount: null,
      wordCountIsEstimated: false,
      retryAfterSeconds: 30,
    })

    renderForm()

    await screen.findByText(/Retrying in 30s/)
    expect(screen.getByRole("button", { name: "Preview" })).toBeDisabled()
  })

  it("shows ready volume, previews and saves a feasible plan", async () => {
    vi.mocked(getReadingVolume).mockResolvedValue({
      state: "ready",
      wordCount: 10000,
      wordCountIsEstimated: false,
      retryAfterSeconds: null,
    })
    vi.mocked(previewReadingPlan).mockResolvedValue(feasiblePreview)
    vi.mocked(saveReadingPlan).mockResolvedValue(savedPlan)
    const onSaved = vi.fn()

    renderForm(onSaved)

    await screen.findByText(/Book volume:/)
    const previewButton = screen.getByRole("button", { name: "Preview" })
    expect(previewButton).toBeEnabled()
    expect(screen.getByRole("button", { name: "Save plan" })).toBeDisabled()

    fireEvent.click(previewButton)

    await screen.findByText(/Finish date:/)
    const saveButton = screen.getByRole("button", { name: "Save plan" })
    await waitFor(() => expect(saveButton).toBeEnabled())

    fireEvent.click(saveButton)

    await waitFor(() => expect(saveReadingPlan).toHaveBeenCalledTimes(1))
    expect(onSaved).toHaveBeenCalledWith(savedPlan)
  })

  it("shows deficit and suggestion for an unreachable deadline and cannot save", async () => {
    vi.mocked(getReadingVolume).mockResolvedValue({
      state: "ready",
      wordCount: 10000,
      wordCountIsEstimated: true,
      retryAfterSeconds: null,
    })
    vi.mocked(previewReadingPlan).mockResolvedValue({
      ...feasiblePreview,
      feasible: false,
      reason: "deadline",
      finishDate: null,
      days: [],
      totalMinutes: 0,
      totalWords: 0,
      shortfallMinutes: 25,
      suggestedExtraMinutesPerDay: 7,
    })

    renderForm()

    await screen.findByText(/\(approximate\)/)
    fireEvent.click(screen.getByRole("button", { name: "Preview" }))

    await screen.findByText(/Shortfall: 25 min/)
    expect(screen.getByText(/Add about 7 minutes/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Save plan" })).toBeDisabled()
  })

  it("reports undetermined zero volume and disables preview", async () => {
    vi.mocked(getReadingVolume).mockResolvedValue({
      state: "ready",
      wordCount: 0,
      wordCountIsEstimated: false,
      retryAfterSeconds: null,
    })

    renderForm()

    await screen.findByText(/Book volume could not be determined/)
    expect(screen.getByRole("button", { name: "Preview" })).toBeDisabled()
  })
})
