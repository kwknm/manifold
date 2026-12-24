import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { StarRating } from "@/components/reviews/star-rating"

describe("StarRating", () => {
  it("renders five icons, the numeric value and accessible label", () => {
    const { container } = render(<StarRating rating={4.5} />)

    expect(screen.getByText("4.5")).toBeInTheDocument()
    expect(
      screen.getByRole("img", { name: "Rating: 4.5 out of 5 stars" })
    ).toBeInTheDocument()
    expect(container.querySelectorAll("svg")).toHaveLength(5)
  })

  it("renders whole ratings without a decimal suffix", () => {
    render(<StarRating rating={5} />)

    expect(screen.getByText("5")).toBeInTheDocument()
    expect(
      screen.getByRole("img", { name: "Rating: 5 out of 5 stars" })
    ).toBeInTheDocument()
  })
})
