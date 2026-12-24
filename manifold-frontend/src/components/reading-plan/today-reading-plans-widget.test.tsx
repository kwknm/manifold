import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { TodayReadingPlansWidget } from "@/components/reading-plan/today-reading-plans-widget"
import { getTodayReadingPlans } from "@/lib/api/reading-plan"
import type { TodayReadingPlans } from "@/lib/api/types"
import {
  formatPlanDate,
  formatWordCount,
} from "@/lib/reading-plan-format"

vi.mock("@/lib/api/reading-plan", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/reading-plan")>()),
  getTodayReadingPlans: vi.fn(),
}))

const summary: TodayReadingPlans = {
  todayGoalWords: 1000,
  todayRemainingWords: 400,
  todayGoalMinutes: 10,
  todayRemainingMinutes: 4,
  items: [
    {
      planId: "plan-1",
      bookId: "book-1",
      title: "Dune",
      authors: ["Frank Herbert"],
      coverUrl: null,
      today: "2026-12-23",
      timeZone: "UTC",
      startDate: "2026-12-20",
      finishDate: "2027-01-10",
      deadline: null,
      wordsPerMinute: 100,
      todayGoalWords: 600,
      todayRemainingWords: 400,
      todayGoalMinutes: 6,
      todayRemainingMinutes: 4,
    },
    {
      planId: "plan-2",
      bookId: "book-2",
      title: "Foundation",
      authors: ["Isaac Asimov"],
      coverUrl: null,
      today: "2026-12-23",
      timeZone: "UTC",
      startDate: "2026-12-20",
      finishDate: "2027-01-15",
      deadline: null,
      wordsPerMinute: 100,
      todayGoalWords: 400,
      todayRemainingWords: 0,
      todayGoalMinutes: 4,
      todayRemainingMinutes: 0,
    },
  ],
}

const zeroGoalItems: TodayReadingPlans = {
  todayGoalWords: 0,
  todayRemainingWords: 0,
  todayGoalMinutes: 0,
  todayRemainingMinutes: 0,
  items: [
    {
      planId: "plan-rest",
      bookId: "book-rest",
      title: "Rest Day Book",
      authors: ["Rest Author"],
      coverUrl: null,
      today: "2026-12-23",
      timeZone: "UTC",
      startDate: "2026-12-20",
      finishDate: "2027-01-10",
      deadline: null,
      wordsPerMinute: 100,
      todayGoalWords: 0,
      todayRemainingWords: 0,
      todayGoalMinutes: 0,
      todayRemainingMinutes: 0,
    },
    {
      planId: "plan-future",
      bookId: "book-future",
      title: "Future Book",
      authors: ["Future Author"],
      coverUrl: null,
      today: "2026-12-26",
      timeZone: "Pacific/Kiritimati",
      startDate: "2026-12-27",
      finishDate: "2027-01-20",
      deadline: null,
      wordsPerMinute: 100,
      todayGoalWords: 0,
      todayRemainingWords: 0,
      todayGoalMinutes: 0,
      todayRemainingMinutes: 0,
    },
  ],
}

function normalizeText(value: string) {
  return value.replace(/\s+/g, " ").trim()
}

function renderWidget() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <TodayReadingPlansWidget />
      </MemoryRouter>
    </QueryClientProvider>
  )
}

describe("TodayReadingPlansWidget", () => {
  beforeEach(() => {
    vi.mocked(getTodayReadingPlans).mockReset()
  })

  it("shows a busy skeleton section while loading", () => {
    vi.mocked(getTodayReadingPlans).mockReturnValue(new Promise(() => {}))

    renderWidget()

    expect(screen.getByRole("region", { name: "Today" })).toHaveAttribute(
      "aria-busy",
      "true"
    )
  })

  it("shows the overall goal, plan breakdown, done badge and links", async () => {
    vi.mocked(getTodayReadingPlans).mockResolvedValue(summary)

    renderWidget()

    await screen.findByText("Dune")
    expect(screen.getByText("Foundation")).toBeInTheDocument()

    const pageText = normalizeText(document.body.textContent ?? "")
    expect(pageText).toContain(
      normalizeText(`${formatWordCount(400)} words left`)
    )
    expect(pageText).toContain(
      normalizeText(
        `of ${formatWordCount(1000)} words planned today · 4 min remaining`
      )
    )

    expect(screen.getByText("Done")).toBeInTheDocument()

    const readLinks = screen.getAllByRole("link", { name: "Read" })
    const planLinks = screen.getAllByRole("link", { name: "Open plan" })
    expect(readLinks.map((link) => link.getAttribute("href"))).toEqual([
      "/books/book-1/read",
      "/books/book-2/read",
    ])
    expect(planLinks.map((link) => link.getAttribute("href"))).toEqual([
      "/books/book-1/plan",
      "/books/book-2/plan",
    ])
  })

  it("shows rest-day and future-start badges and time zone dates", async () => {
    vi.mocked(getTodayReadingPlans).mockResolvedValue(zeroGoalItems)

    renderWidget()

    await screen.findByText("Rest Day Book")
    expect(screen.getByText("Rest day")).toBeInTheDocument()
    expect(screen.getByText("No reading planned today")).toBeInTheDocument()

    const pageText = normalizeText(document.body.textContent ?? "")
    expect(pageText).toContain(
      normalizeText(`Starts ${formatPlanDate("2026-12-27")}`)
    )
    expect(pageText).toContain(
      normalizeText(`${formatPlanDate("2026-12-23")} · UTC`)
    )
    expect(pageText).toContain(
      normalizeText(
        `${formatPlanDate("2026-12-26")} · Pacific/Kiritimati`
      )
    )
  })

  it("renders nothing when there are no active plans", async () => {
    vi.mocked(getTodayReadingPlans).mockResolvedValue({
      todayGoalWords: 0,
      todayRemainingWords: 0,
      todayGoalMinutes: 0,
      todayRemainingMinutes: 0,
      items: [],
    })

    renderWidget()

    await waitFor(() => {
      expect(
        screen.queryByRole("region", { name: "Today" })
      ).not.toBeInTheDocument()
    })
  })

  it("shows an error alert and retries on Try again", async () => {
    vi.mocked(getTodayReadingPlans)
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce(summary)

    renderWidget()

    const alert = await screen.findByRole("alert")
    expect(alert).toHaveTextContent("Could not load today's reading plans")
    expect(alert).toHaveTextContent("boom")

    fireEvent.click(screen.getByRole("button", { name: "Try again" }))

    await waitFor(() => {
      expect(screen.getByText("Dune")).toBeInTheDocument()
    })
  })
})
