import { describe, expect, it } from "vitest"

import { reviewSchema } from "@/lib/review-schemas"

function validInput(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    rating: 4.5,
    content: "Great book",
    quoteNoteIds: [],
    ...overrides,
  }
}

describe("reviewSchema", () => {
  it.each([0.5, 1.5, 4.5, 5])("accepts valid rating %s", (rating) => {
    expect(reviewSchema.safeParse(validInput({ rating })).success).toBe(true)
  })

  it.each([0, 0.3, 1.25, 5.5, 6])("rejects invalid rating %s", (rating) => {
    const result = reviewSchema.safeParse(validInput({ rating }))

    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues[0]?.message).toBe(
        "Rating must be between 0.5 and 5 in steps of 0.5."
      )
    }
  })

  it.each(["", "   "])("rejects empty content %j", (content) => {
    const result = reviewSchema.safeParse(validInput({ content }))

    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues[0]?.message).toBe("Review text is required.")
    }
  })

  it("rejects content longer than 4000", () => {
    const result = reviewSchema.safeParse(
      validInput({ content: "x".repeat(4001) })
    )

    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues[0]?.message).toBe(
        "Review is limited to 4000 characters."
      )
    }
  })

  it("accepts content at exactly 4000 characters", () => {
    expect(
      reviewSchema.safeParse(validInput({ content: "x".repeat(4000) })).success
    ).toBe(true)
  })
})
