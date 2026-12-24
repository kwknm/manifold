import { expect, test } from "@playwright/test"

import { createEpub } from "./fixtures"
import { installMockApi, type MockBook } from "./support/mockApi"

const bookA: MockBook = {
  id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
  title: "Review Test Book",
  authors: ["Review Author"],
  ...createEpub(),
}

const foreignBookId = "cccccccc-cccc-cccc-cccc-cccccccccccc"

test("public reviews feed exposes foreign review without book access and toggles likes", async ({
  page,
}) => {
  const state = await installMockApi(page, [bookA])
  state.reviews.push({
    id: "foreign-review-1",
    bookId: foreignBookId,
    ownerUserId: "22222222-2222-2222-2222-222222222222",
    authorName: "other_reader",
    content: "A foreign review visible to every signed-in reader.",
    rating: 4.5,
    quoteNoteIds: [],
    foreignQuoteTexts: ["Foreign attached quote"],
    bookTitleOverride: "Foreign Reader Book",
    coverUrlOverride: null,
    createdAt: new Date(Date.UTC(2026, 11, 23, 12, 0, 0)).toISOString(),
    updatedAt: new Date(Date.UTC(2026, 11, 23, 12, 0, 0)).toISOString(),
    likesByUserIds: [],
  })

  await page.goto("/")
  await page.getByRole("link", { name: "Reviews" }).click()
  await expect(page).toHaveURL(/\/reviews$/)
  await expect(page.getByRole("heading", { name: "Reviews", level: 1 })).toBeVisible()

  const card = page
    .locator('[data-slot="card"]')
    .filter({ hasText: "Foreign Reader Book" })
  await expect(card).toBeVisible()
  await expect(card.getByText("Foreign Reader Book")).toBeVisible()
  await expect(card.getByText("other_reader", { exact: true })).toBeVisible()
  await expect(
    card.getByText("A foreign review visible to every signed-in reader.")
  ).toBeVisible()
  await expect(card.getByText("4.5", { exact: true })).toBeVisible()
  await expect(card.getByText("Foreign attached quote")).toBeVisible()
  await expect(card.locator("a")).toHaveCount(0)
  await expect(
    card.getByRole("button", { name: "Edit review" })
  ).toHaveCount(0)
  await expect(
    card.getByRole("button", { name: "Delete review" })
  ).toHaveCount(0)
  await expect(card.getByText("ISBN")).toHaveCount(0)
  await expect(card.getByText("Download")).toHaveCount(0)

  const likeButton = card.getByRole("button", { name: "Like review" })
  await expect(likeButton).toHaveAttribute("aria-pressed", "false")
  await expect(likeButton).toContainText("0")

  await likeButton.click()
  await expect(likeButton).toHaveAttribute("aria-pressed", "true")
  await expect(likeButton).toContainText("1")

  await likeButton.click()
  await expect(likeButton).toHaveAttribute("aria-pressed", "false")
  await expect(likeButton).toContainText("0")

  await page.goto(`/books/${foreignBookId}`)
  await expect(
    page.getByText("This book is not in your library")
  ).toBeVisible()
  await page.goto("/reviews")
  await expect(card).toBeVisible()
})

test("owner creates, edits and deletes a review with quotes and half stars", async ({
  page,
}) => {
  const state = await installMockApi(page, [bookA])
  const timestamp = "2026-12-23T12:00:00.000Z"
  const quoteNoteId = "note-quote-1"
  state.bookNotes.set(bookA.id, [
    {
      id: quoteNoteId,
      bookId: bookA.id,
      locationType: "epub",
      locationVersion: 1,
      location: '{"type":"epub","cfi":"secret-location"}',
      quote: "The quick brown fox",
      comment: "Private note comment",
      createdAt: timestamp,
      updatedAt: timestamp,
    },
    {
      id: "note-comment-2",
      bookId: bookA.id,
      locationType: "epub",
      locationVersion: 1,
      location: '{"type":"epub","cfi":"another-location"}',
      quote: null,
      comment: "Only my private comment, no quote",
      createdAt: timestamp,
      updatedAt: timestamp,
    },
  ])

  await page.goto(`/books/${bookA.id}`)
  await expect(
    page.getByRole("heading", { name: "Your review", level: 2 })
  ).toBeVisible()
  await page.getByRole("button", { name: "Write a review" }).click()

  const writeDialog = page.getByRole("dialog", { name: "Write a review" })
  await expect(writeDialog).toBeVisible()
  await expect(writeDialog.getByText("The quick brown fox")).toBeVisible()
  await expect(
    writeDialog.getByText("Only my private comment, no quote")
  ).toHaveCount(0)
  await expect(writeDialog.getByText("Private note comment")).toHaveCount(0)
  await expect(writeDialog.getByText("secret-location")).toHaveCount(0)

  await writeDialog.getByRole("button", { name: "Create review" }).click()
  await expect(
    writeDialog.getByText("Review text is required.")
  ).toBeVisible()

  const halfStar = writeDialog.getByRole("button", {
    name: "Rate 4.5 stars",
  })
  await halfStar.click()
  await expect(halfStar).toHaveAttribute("aria-pressed", "true")

  await writeDialog
    .getByLabel("Review")
    .fill("A thoughtful and gripping story.")
  const quoteCheckbox = writeDialog.getByRole("checkbox")
  await quoteCheckbox.click()
  await expect(quoteCheckbox).toBeChecked()

  await writeDialog.getByRole("button", { name: "Create review" }).click()
  await expect(writeDialog).toBeHidden()

  const createdCard = page
    .locator('[data-slot="card"]')
    .filter({ hasText: "A thoughtful and gripping story." })
  await expect(createdCard).toBeVisible()
  await expect(createdCard.getByText("4.5", { exact: true })).toBeVisible()
  await expect(createdCard.getByText("The quick brown fox")).toBeVisible()
  await expect(
    createdCard.getByRole("button", { name: "Edit review" })
  ).toBeVisible()
  await expect(
    createdCard.getByRole("button", { name: "Delete review" })
  ).toBeVisible()
  await expect(createdCard.getByText("reader", { exact: true })).toBeVisible()
  await expect(createdCard.getByText("Private note comment")).toHaveCount(0)
  await expect(
    page.getByRole("button", { name: "Write a review" })
  ).toHaveCount(0)

  // Reloading shows the existing review instead of offering a second one.
  await page.reload()
  await expect(createdCard).toBeVisible()
  await expect(
    page.getByRole("button", { name: "Write a review" })
  ).toHaveCount(0)

  await page.getByRole("link", { name: "Reviews" }).click()
  await expect(page).toHaveURL(/\/reviews$/)
  const feedCard = page
    .locator('[data-slot="card"]')
    .filter({ hasText: "A thoughtful and gripping story." })
  await expect(feedCard).toBeVisible()
  await expect(
    feedCard.getByRole("button", { name: "Edit review" })
  ).toBeVisible()
  await expect(
    feedCard.getByRole("button", { name: "Delete review" })
  ).toBeVisible()

  await feedCard.getByRole("button", { name: "Edit review" }).click()
  const editDialog = page.getByRole("dialog", { name: "Edit review" })
  await expect(editDialog).toBeVisible()

  const threeAndHalf = editDialog.getByRole("button", {
    name: "Rate 3.5 stars",
  })
  await threeAndHalf.click()
  await expect(threeAndHalf).toHaveAttribute("aria-pressed", "true")
  await editDialog
    .getByLabel("Review")
    .fill("A revised thoughtful story.")
  const editCheckbox = editDialog.getByRole("checkbox")
  await expect(editCheckbox).toBeChecked()
  await editCheckbox.click()
  await expect(editCheckbox).not.toBeChecked()
  await editDialog.getByRole("button", { name: "Save review" }).click()
  await expect(editDialog).toBeHidden()

  const updatedCard = page
    .locator('[data-slot="card"]')
    .filter({ hasText: "A revised thoughtful story." })
  await expect(updatedCard).toBeVisible()
  await expect(updatedCard.getByText("3.5", { exact: true })).toBeVisible()
  await expect(updatedCard.getByText("The quick brown fox")).toHaveCount(0)

  await updatedCard.getByRole("button", { name: "Edit review" }).click()
  await expect(editDialog).toBeVisible()
  await expect(
    editDialog.getByRole("button", { name: "Rate 3.5 stars" })
  ).toHaveAttribute("aria-pressed", "true")
  await expect(editDialog.getByLabel("Review")).toHaveValue(
    "A revised thoughtful story."
  )
  await expect(editDialog.getByRole("checkbox")).not.toBeChecked()
  await editDialog.getByRole("button", { name: "Cancel" }).click()
  await expect(editDialog).toBeHidden()

  await updatedCard.getByRole("button", { name: "Delete review" }).click()
  const confirmDialog = page.getByRole("alertdialog", {
    name: "Delete review?",
  })
  await expect(confirmDialog).toBeVisible()
  await confirmDialog.getByRole("button", { name: "Cancel" }).click()
  await expect(confirmDialog).toBeHidden()
  await expect(updatedCard).toBeVisible()

  await updatedCard.getByRole("button", { name: "Delete review" }).click()
  await expect(confirmDialog).toBeVisible()
  await confirmDialog
    .getByRole("button", { name: "Delete", exact: true })
    .click()
  await expect(updatedCard).toHaveCount(0)
  await expect(page.getByText("No reviews yet.")).toBeVisible()

  await page.goto(`/books/${bookA.id}`)
  await expect(
    page.getByRole("button", { name: "Write a review" })
  ).toBeVisible()
})
