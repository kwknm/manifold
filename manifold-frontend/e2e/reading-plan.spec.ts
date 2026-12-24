import { expect, test } from "@playwright/test"

import { createEpub } from "./fixtures"
import { installMockApi, type MockBook } from "./support/mockApi"

const BOOK_ID = "88888888-8888-8888-8888-888888888888"

const book: MockBook = {
  id: BOOK_ID,
  title: "Plan EPUB",
  authors: ["Plan Author"],
  ...createEpub(),
}

test("book reading plan: volume, preview, save, today goal, recalculate and finished hides card", async ({
  page,
}) => {
  const state = await installMockApi(page, [book])

  await page.goto(`/books/${book.id}`)
  await expect(page.getByRole("heading", { name: "Plan EPUB" })).toBeVisible()

  await page.getByRole("button", { name: "Create reading plan" }).click()
  await expect(page.getByText(/Book volume:/)).toBeVisible()

  const previewButton = page.getByRole("button", { name: "Preview" })
  await expect(previewButton).toBeEnabled()
  await previewButton.click()

  await expect(page.getByText(/Finish date:/)).toBeVisible()
  const saveButton = page.getByRole("button", { name: "Save plan" })
  await expect(saveButton).toBeEnabled()
  await saveButton.click()

  await expect(page.getByText("Reading plan", { exact: true })).toBeVisible()
  await expect(page.getByText("Today’s goal")).toBeVisible()
  await expect(page.getByText(/words$/).first()).toBeVisible()
  await expect(page.getByText(/Finish by/)).toBeVisible()

  await page.getByRole("button", { name: "Recalculate" }).click()
  await expect(page.getByText("Reading plan", { exact: true })).toBeVisible()

  state.progress.set(book.id, {
    locationType: "epub",
    locationVersion: 1,
    location: "{}",
    percent: 100,
    status: "finished",
    updatedAt: new Date().toISOString(),
  })
  await page.reload()

  await expect(page.getByRole("heading", { name: "Plan EPUB" })).toBeVisible()
  await expect(page.getByText("Reading plan", { exact: true })).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Create reading plan" })).toHaveCount(0)
})
