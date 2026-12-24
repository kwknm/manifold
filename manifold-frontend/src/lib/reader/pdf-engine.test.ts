import { describe, expect, it } from "vitest"

import { computePdfPercent } from "@/lib/reader/pdf-engine"

describe("computePdfPercent", () => {
  it("uses zero-based page boundaries for multi-page PDFs", () => {
    expect(computePdfPercent(1, 3)).toBe(0)
    expect(computePdfPercent(2, 3)).toBe(50)
    expect(computePdfPercent(3, 3)).toBe(100)
  })

  it("keeps single-page PDFs at zero on open", () => {
    expect(computePdfPercent(1, 1)).toBe(0)
  })
})
