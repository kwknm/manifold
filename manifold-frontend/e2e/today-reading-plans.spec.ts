import { expect, test, type Page } from "@playwright/test"

import { createEpub } from "./fixtures"
import { installMockApi, type MockBook } from "./support/mockApi"

const bookA: MockBook = {
  id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
  title: "Today Plan Alpha",
  authors: ["Alpha Author"],
  ...createEpub(),
}

const bookB: MockBook = {
  id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
  title: "Today Plan Beta",
  authors: ["Beta Author"],
  ...createEpub(),
}

async function createPlan(page: Page, bookId: string) {
  await page.goto(`/books/${bookId}`)
  await page.getByRole("button", { name: "Create reading plan" }).click()

  const previewButton = page.getByRole("button", { name: "Preview" })
  await expect(previewButton).toBeEnabled()
  await previewButton.click()

  const saveButton = page.getByRole("button", { name: "Save plan" })
  await expect(saveButton).toBeEnabled()
  await saveButton.click()

  await expect(page.getByText("Reading plan", { exact: true })).toBeVisible()
}

test("today widget aggregates both active plans and links to the plan page", async ({
  page,
}) => {
  await installMockApi(page, [bookA, bookB])

  await createPlan(page, bookA.id)
  await createPlan(page, bookB.id)

  await page.goto("/")

  const today = page.getByRole("region", { name: "Today" })
  await expect(today).toBeVisible()
  await expect(today.getByText(bookA.title)).toBeVisible()
  await expect(today.getByText(bookB.title)).toBeVisible()
  await expect(today.getByText(/words left/)).toBeVisible()
  await expect(today.getByRole("link", { name: "Read" })).toHaveCount(2)
  await expect(today.getByRole("link", { name: "Open plan" })).toHaveCount(2)

  const cardA = today
    .locator('[data-slot="card"]')
    .filter({ hasText: bookA.title })
  await cardA.getByRole("link", { name: "Open plan" }).click()

  await expect(page).toHaveURL(new RegExp(`/books/${bookA.id}/plan$`))
})

test("today widget drops a finished plan and hides after deleting the last plan without reload", async ({
  page,
}) => {
  const state = await installMockApi(page, [bookA, bookB])

  await createPlan(page, bookA.id)
  await createPlan(page, bookB.id)

  await page.goto("/")

  let today = page.getByRole("region", { name: "Today" })
  await expect(today).toBeVisible()
  await expect(today.getByText(bookA.title)).toBeVisible()
  await expect(today.getByText(bookB.title)).toBeVisible()

  // External server-state change: a finished book closes its plan lazily.
  state.progress.set(bookA.id, {
    locationType: "epub",
    locationVersion: 1,
    location: "{}",
    percent: 100,
    status: "finished",
    updatedAt: new Date().toISOString(),
  })
  await page.reload()

  today = page.getByRole("region", { name: "Today" })
  await expect(today).toBeVisible()
  await expect(today.getByText(bookB.title)).toBeVisible()
  await expect(today.getByText(bookA.title)).toHaveCount(0)

  // Client-side navigation only from here: no page.goto, no reload.
  const cardB = today
    .locator('[data-slot="card"]')
    .filter({ hasText: bookB.title })
  await cardB.getByRole("link", { name: "Open plan" }).click()
  await expect(page).toHaveURL(new RegExp(`/books/${bookB.id}/plan$`))

  await page.getByRole("button", { name: "Delete plan" }).click()
  await expect(
    page.getByRole("heading", { name: bookB.title })
  ).toBeVisible()

  await page.getByRole("link", { name: "Back to library" }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole("region", { name: "Today" })).toHaveCount(0)
})
