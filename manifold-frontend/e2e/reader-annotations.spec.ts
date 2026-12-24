import { expect, test, type Frame, type Page } from "@playwright/test"

import {
  READER_VIEWPORT,
  createEpub,
  createFb2,
  createPdf,
} from "./fixtures"
import { installMockApi, type MockBook } from "./support/mockApi"

test.use({ viewport: READER_VIEWPORT })

const EPUB_ID = "a1111111-1111-1111-1111-111111111111"
const FB2_ID = "a2222222-2222-2222-2222-222222222222"
const PDF_ID = "a3333333-3333-3333-3333-333333333333"
const FAILURE_EPUB_ID = "a4444444-4444-4444-4444-444444444444"

function epubBook(id = EPUB_ID): MockBook {
  return {
    id,
    title: "Annotated EPUB",
    authors: ["Test Author"],
    ...createEpub(),
  }
}

function childFrame(page: Page): Frame {
  const frame = page
    .frames()
    .find((candidate) => candidate !== page.mainFrame())
  if (!frame) {
    throw new Error("Child frame is not available yet")
  }
  return frame
}

async function selectTextInFrame(frame: Frame, text: string) {
  return frame.evaluate((target) => {
    const paragraphs = Array.from(document.querySelectorAll("p"))
    for (const paragraph of paragraphs) {
      if (!paragraph.textContent?.includes(target)) {
        continue
      }
      const walker = document.createTreeWalker(paragraph, 4)
      let node = walker.nextNode()
      while (node) {
        if (node.textContent?.includes(target)) {
          const textNode = node as Text
          const index = textNode.data.indexOf(target)
          if (index < 0) {
            return false
          }
          const range = document.createRange()
          range.setStart(textNode, index)
          range.setEnd(textNode, index + target.length)
          const selection = window.getSelection()
          if (!selection) {
            return false
          }
          selection.removeAllRanges()
          selection.addRange(range)
          document.dispatchEvent(new Event("selectionchange"))
          return true
        }
        node = walker.nextNode()
      }
    }
    return false
  }, text)
}

async function highlightTexts(frame: Frame) {
  return frame.evaluate(() =>
    Array.from(CSS.highlights.get("manifold-notes") ?? []).map((range) =>
      range.toString()
    )
  )
}

async function selectionTextInFrame(frame: Frame) {
  return frame.evaluate(() => window.getSelection()?.toString() ?? "")
}

async function selectionTextInPage(page: Page) {
  return page.evaluate(() => window.getSelection()?.toString() ?? "")
}

test("EPUB annotations: bookmark, highlight, comment, edit, jump, click and delete", async ({
  page,
}) => {
  test.setTimeout(60_000)
  const book = epubBook()
  const state = await installMockApi(page, [book])

  await page.goto(`/books/${book.id}/read`)
  const readerFrame = page.frameLocator("iframe")
  await expect(
    readerFrame.getByText("First chapter opening text.")
  ).toBeVisible({ timeout: 20_000 })

  await page.getByRole("button", { name: "Add bookmark" }).click()
  await expect
    .poll(() => state.bookmarks.get(book.id)?.length ?? 0)
    .toBe(1)
  expect(state.bookmarks.get(book.id)?.[0]?.locationType).toBe("epub")
  await expect(
    page.getByRole("button", { name: "Remove bookmark" })
  ).toBeVisible()

  await page.getByRole("button", { name: "Bookmarks & notes" }).click()
  const sheet = page.getByRole("dialog")
  await expect(
    sheet.getByRole("heading", { name: "Bookmarks", exact: true })
  ).toBeVisible()
  await expect(
    sheet.getByRole("region", { name: "Bookmarks" })
  ).toContainText("Bookmark 1")
  await sheet.getByRole("button", { name: "Close" }).click()
  await expect(sheet).toBeHidden()

  const frame = childFrame(page)
  expect(await selectTextInFrame(frame, "First chapter")).toBe(true)
  const selectionToolbar = page.getByRole("toolbar", {
    name: "Selection actions",
  })
  await expect(selectionToolbar).toBeVisible({ timeout: 10_000 })
  await expect.poll(() => selectionTextInFrame(frame)).toBe("First chapter")

  await page.keyboard.press("ArrowRight")
  await frame.evaluate(() => {
    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })
    )
  })
  await expect(selectionToolbar).toBeVisible()
  await expect(
    readerFrame.getByText("First chapter opening text.")
  ).toBeVisible()

  await page.keyboard.press("Escape")
  await expect(selectionToolbar).toBeHidden()
  await expect.poll(() => selectionTextInFrame(frame)).toBe("")

  expect(await selectTextInFrame(frame, "First chapter")).toBe(true)
  await expect(selectionToolbar).toBeVisible({ timeout: 10_000 })
  await readerFrame.getByText("First chapter opening text.").click()
  await expect(selectionToolbar).toBeHidden()

  expect(await selectTextInFrame(frame, "First chapter")).toBe(true)
  await expect(selectionToolbar).toBeVisible({ timeout: 10_000 })
  await expect.poll(() => selectionTextInFrame(frame)).toBe("First chapter")
  await selectionToolbar.getByRole("button", { name: "Highlight" }).click()
  await expect(selectionToolbar).toBeHidden()
  await expect.poll(() => selectionTextInFrame(frame)).toBe("")
  await expect
    .poll(() => state.bookNotes.get(book.id)?.length ?? 0)
    .toBe(1)
  expect(state.bookNotes.get(book.id)?.[0]).toMatchObject({
    quote: "First chapter",
    comment: null,
    locationType: "epub",
  })
  await expect
    .poll(async () => highlightTexts(frame))
    .toContain("First chapter")

  expect(await selectTextInFrame(frame, "quick brown fox")).toBe(true)
  await expect(selectionToolbar).toBeVisible({ timeout: 10_000 })
  await expect.poll(() => selectionTextInFrame(frame)).toBe("quick brown fox")
  await selectionToolbar.getByRole("button", { name: "Add note" }).click()

  const editor = page.getByRole("dialog")
  await expect(
    editor.getByRole("heading", { name: "Add note" })
  ).toBeVisible()
  await expect(editor.getByLabel("Quote")).toHaveValue("quick brown fox")
  await editor.getByLabel("Comment").fill("My comment")
  await editor.getByRole("button", { name: "Save" }).click()
  await expect(editor).toBeHidden()
  await expect.poll(() => selectionTextInFrame(frame)).toBe("")
  await expect
    .poll(() => state.bookNotes.get(book.id)?.length ?? 0)
    .toBe(2)
  await expect
    .poll(async () => (await highlightTexts(frame)).join("|"))
    .toContain("quick brown fox")

  expect(await selectTextInFrame(frame, "lazy dog")).toBe(true)
  await expect(selectionToolbar).toBeVisible({ timeout: 10_000 })
  await expect.poll(() => selectionTextInFrame(frame)).toBe("lazy dog")
  await selectionToolbar.getByRole("button", { name: "Add note" }).click()
  const cancelEditor = page.getByRole("dialog")
  await expect(
    cancelEditor.getByRole("heading", { name: "Add note" })
  ).toBeVisible()
  await cancelEditor.getByRole("button", { name: "Cancel" }).click()
  await expect(cancelEditor).toBeHidden()
  await expect(selectionToolbar).toBeHidden()
  await expect.poll(() => selectionTextInFrame(frame)).toBe("")

  expect(await selectTextInFrame(frame, "lazy dog")).toBe(true)
  await expect(selectionToolbar).toBeVisible({ timeout: 10_000 })
  await expect.poll(() => selectionTextInFrame(frame)).toBe("lazy dog")
  await page.keyboard.press("Escape")
  await expect(selectionToolbar).toBeHidden()
  await expect.poll(() => selectionTextInFrame(frame)).toBe("")

  await page.getByRole("button", { name: "Bookmarks & notes" }).click()
  const panel = page.getByRole("dialog")
  const notesRegion = panel.getByRole("region", { name: "Notes" })
  await expect(notesRegion).toContainText("My comment")
  const noteItem = notesRegion
    .getByRole("listitem")
    .filter({ hasText: "My comment" })
  const oldLocation = state.bookNotes
    .get(book.id)
    ?.find((note) => note.comment === "My comment")?.location
  expect(oldLocation).toBeTruthy()
  await noteItem.getByRole("button", { name: "Edit note" }).click()

  const editDialog = page.getByRole("dialog")
  await expect(
    editDialog.getByRole("heading", { name: "Edit note" })
  ).toBeVisible()
  await editDialog.getByLabel("Comment").fill("Updated comment")
  await editDialog.getByRole("button", { name: "Save" }).click()
  await expect(editDialog).toBeHidden()
  await expect
    .poll(
      () =>
        state.bookNotes
          .get(book.id)
          ?.find((note) => note.quote === "quick brown fox")?.comment
    )
    .toBe("Updated comment")
  expect(
    state.bookNotes
      .get(book.id)
      ?.find((note) => note.quote === "quick brown fox")?.location
  ).toBe(oldLocation)

  await page.getByRole("button", { name: "Contents" }).click()
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Chapter Two", exact: true })
    .click()
  await expect(
    readerFrame.getByText("Second chapter text for navigation.")
  ).toBeVisible({ timeout: 15_000 })

  await page.getByRole("button", { name: "Bookmarks & notes" }).click()
  const notesAfterNavigation = page
    .getByRole("dialog")
    .getByRole("region", { name: "Notes" })
  const firstNoteItem = notesAfterNavigation
    .getByRole("listitem")
    .filter({ hasText: "First chapter" })
  await firstNoteItem.getByRole("button").first().click()
  await expect(page.getByRole("dialog")).toBeHidden()
  await expect(
    readerFrame.getByText("First chapter opening text.")
  ).toBeVisible({ timeout: 15_000 })

  const currentFrame = childFrame(page)
  const point = await currentFrame.evaluate(() => {
    const highlight = CSS.highlights.get("manifold-notes")
    if (!highlight) {
      return null
    }
    for (const entry of highlight) {
      const range = entry as Range
      if (!range.toString().includes("First chapter")) {
        continue
      }
      const rect = range.getBoundingClientRect()
      const frameRect = (
        document.defaultView?.frameElement as Element
      ).getBoundingClientRect()
      return {
        x: frameRect.left + rect.left + Math.min(rect.width / 2, 20),
        y: frameRect.top + rect.top + Math.min(rect.height / 2, 8),
      }
    }
    return null
  })
  expect(point).not.toBeNull()
  if (point) {
    await page.mouse.click(point.x, point.y)
  }
  await expect(
    page.getByRole("dialog").getByRole("heading", { name: "Edit note" })
  ).toBeVisible()
  await page.getByRole("button", { name: "Cancel" }).click()
  await expect(page.getByRole("dialog")).toBeHidden()

  await page.getByRole("button", { name: "Bookmarks & notes" }).click()
  const bookmarksRegion = page
    .getByRole("dialog")
    .getByRole("region", { name: "Bookmarks" })
  await bookmarksRegion
    .getByRole("listitem")
    .getByRole("button", { name: "Delete bookmark" })
    .click()
  await bookmarksRegion.getByRole("button", { name: "Confirm" }).click()
  await expect
    .poll(() => state.bookmarks.get(book.id)?.length ?? 0)
    .toBe(0)

  const deletionNotes = page
    .getByRole("dialog")
    .getByRole("region", { name: "Notes" })
  await deletionNotes
    .getByRole("listitem")
    .filter({ hasText: "First chapter" })
    .getByRole("button", { name: "Edit note" })
    .click()
  const deleteDialog = page.getByRole("dialog")
  await deleteDialog.getByRole("button", { name: "Delete" }).click()
  await deleteDialog.getByRole("button", { name: "Confirm" }).click()
  await expect
    .poll(() => state.bookNotes.get(book.id)?.length ?? 0)
    .toBe(1)
})

test("FB2 annotations: bookmark, quote highlight survives theme change and note jump", async ({
  page,
}) => {
  const book: MockBook = {
    id: FB2_ID,
    title: "Annotated FB2",
    authors: ["Ivan Petrov"],
    ...createFb2(),
  }
  const state = await installMockApi(page, [book])

  await page.goto(`/books/${book.id}/read`)
  const readerFrame = page.frameLocator("iframe")
  await expect(
    readerFrame.locator("p").filter({ hasText: "Первый абзац книги." }).first()
  ).toBeVisible({ timeout: 20_000 })

  await page.getByRole("button", { name: "Add bookmark" }).click()
  await expect
    .poll(() => state.bookmarks.get(book.id)?.length ?? 0)
    .toBe(1)
  expect(state.bookmarks.get(book.id)?.[0]?.locationType).toBe("fb2")

  const frame = childFrame(page)
  expect(await selectTextInFrame(frame, "Первый абзац")).toBe(true)
  const selectionToolbar = page.getByRole("toolbar", {
    name: "Selection actions",
  })
  await expect(selectionToolbar).toBeVisible({ timeout: 10_000 })
  await expect.poll(() => selectionTextInFrame(frame)).toBe("Первый абзац")

  await readerFrame.locator("[data-note-id='n1']").click()
  await expect(selectionToolbar).toBeHidden()
  const footnoteDialog = page.getByRole("dialog")
  await expect(footnoteDialog.getByText("Текст сноски").first()).toBeVisible()
  await footnoteDialog.getByRole("button", { name: "Close" }).click()
  await expect(footnoteDialog).toBeHidden()

  expect(await selectTextInFrame(frame, "Первый абзац")).toBe(true)
  await expect(selectionToolbar).toBeVisible({ timeout: 10_000 })
  await expect.poll(() => selectionTextInFrame(frame)).toBe("Первый абзац")
  await selectionToolbar.getByRole("button", { name: "Add note" }).click()

  const editor = page.getByRole("dialog")
  await editor.getByLabel("Comment").fill("FB2 comment")
  await editor.getByRole("button", { name: "Save" }).click()
  await expect(editor).toBeHidden()
  await expect.poll(() => selectionTextInFrame(frame)).toBe("")
  await expect
    .poll(() => state.bookNotes.get(book.id)?.length ?? 0)
    .toBe(1)
  expect(state.bookNotes.get(book.id)?.[0]).toMatchObject({
    quote: "Первый абзац",
    comment: "FB2 comment",
    locationType: "fb2",
  })

  await expect
    .poll(async () => (await highlightTexts(frame)).join("|"))
    .toContain("Первый абзац")

  await page.getByRole("button", { name: "Settings" }).click()
  const settingsSheet = page.getByRole("dialog")
  await settingsSheet.getByLabel("Theme").click()
  await page.getByRole("option", { name: "Dark", exact: true }).click()
  await settingsSheet.getByRole("button", { name: "Close" }).click()
  await expect(settingsSheet).toBeHidden()

  await expect
    .poll(async () => (await highlightTexts(frame)).join("|"))
    .toContain("Первый абзац")

  await page.getByRole("button", { name: "Bookmarks & notes" }).click()
  const notesRegion = page
    .getByRole("dialog")
    .getByRole("region", { name: "Notes" })
  await expect(notesRegion).toContainText("FB2 comment")
  await expect(notesRegion).toContainText("Первый абзац")
  await notesRegion
    .getByRole("listitem")
    .filter({ hasText: "FB2 comment" })
    .getByRole("button")
    .first()
    .click()
  await expect(page.getByRole("dialog")).toBeHidden()
  await expect(
    readerFrame.locator("p").filter({ hasText: "Первый абзац книги." }).first()
  ).toBeVisible()
})

test("PDF annotations: text layer, selection, highlight click, rapid navigation and note jump", async ({
  page,
}) => {
  const book: MockBook = {
    id: PDF_ID,
    title: "Annotated PDF",
    authors: ["PDF Author"],
    ...createPdf(3),
  }
  const state = await installMockApi(page, [book])

  await page.goto(`/books/${book.id}/read`)
  const pageOne = page
    .locator(".textLayer span", { hasText: "Page 1" })
    .first()
  await expect(pageOne).toBeVisible({ timeout: 20_000 })

  const selected = await page.evaluate(() => {
    const span = Array.from(
      document.querySelectorAll(".textLayer span")
    ).find((element) => element.textContent?.includes("Page 1"))
    if (!span) {
      return false
    }
    const walker = document.createTreeWalker(span, 4)
    const textNode = walker.nextNode() as Text | null
    if (!textNode) {
      return false
    }
    const index = textNode.data.indexOf("Page")
    if (index < 0) {
      return false
    }
    const range = document.createRange()
    range.setStart(textNode, index)
    range.setEnd(textNode, index + "Page".length)
    const selection = window.getSelection()
    if (!selection) {
      return false
    }
    selection.removeAllRanges()
    selection.addRange(range)
    document.dispatchEvent(new Event("selectionchange"))
    return true
  })
  expect(selected).toBe(true)

  const selectionToolbar = page.getByRole("toolbar", {
    name: "Selection actions",
  })
  await expect(selectionToolbar).toBeVisible({ timeout: 10_000 })
  await expect.poll(() => selectionTextInPage(page)).toBe("Page")
  await selectionToolbar.getByRole("button", { name: "Add note" }).click()

  const editor = page.getByRole("dialog")
  await expect(editor.getByLabel("Quote")).toHaveValue("Page")
  await editor.getByLabel("Comment").fill("PDF comment")
  await editor.getByRole("button", { name: "Save" }).click()
  await expect(editor).toBeHidden()
  await expect.poll(() => selectionTextInPage(page)).toBe("")
  await expect
    .poll(() => state.bookNotes.get(book.id)?.length ?? 0)
    .toBe(1)
  const note = state.bookNotes.get(book.id)?.[0]
  expect(note).toMatchObject({
    quote: "Page",
    comment: "PDF comment",
    locationType: "pdf",
  })
  const anchor = JSON.parse(note?.location ?? "{}")
  expect(anchor).toMatchObject({ type: "pdf", page: 1 })
  expect(anchor.end - anchor.start).toBeGreaterThan(0)

  await expect
    .poll(async () =>
      page.evaluate(() =>
        Array.from(CSS.highlights.get("manifold-notes") ?? []).map((range) =>
          range.toString()
        )
      )
    )
    .toContain("Page")

  const spanBox = await pageOne.boundingBox()
  expect(spanBox).not.toBeNull()
  if (spanBox) {
    await page.mouse.click(
      spanBox.x + 10,
      spanBox.y + spanBox.height / 2
    )
  }
  const editDialog = page.getByRole("dialog")
  await expect(
    editDialog.getByRole("heading", { name: "Edit note" })
  ).toBeVisible({ timeout: 10_000 })
  await expect(editDialog.getByLabel("Comment")).toHaveValue("PDF comment")
  await editDialog.getByRole("button", { name: "Cancel" }).click()
  await expect(editDialog).toBeHidden()

  await page.getByRole("button", { name: "Next page" }).click()
  await page.getByRole("button", { name: "Next page" }).click()
  await expect(
    page.locator(".textLayer span", { hasText: "Page 3" }).first()
  ).toBeVisible({ timeout: 15_000 })
  await expect(page.locator(".textLayer")).toHaveCount(1)
  await expect(
    page.locator("div.h-full.w-full.overflow-hidden canvas")
  ).toHaveCount(1)

  await page.getByRole("button", { name: "Previous page" }).click()
  await expect(
    page.locator(".textLayer span", { hasText: "Page 2" }).first()
  ).toBeVisible({ timeout: 15_000 })

  await page.getByRole("button", { name: "Add bookmark" }).click()
  await expect
    .poll(() => state.bookmarks.get(book.id)?.length ?? 0)
    .toBe(1)
  const bookmark = state.bookmarks.get(book.id)?.[0]
  expect(bookmark?.locationType).toBe("pdf")
  expect(JSON.parse(bookmark?.location ?? "{}")).toMatchObject({
    type: "pdf",
    page: 2,
  })

  await page.getByRole("button", { name: "Bookmarks & notes" }).click()
  const notesRegion = page
    .getByRole("dialog")
    .getByRole("region", { name: "Notes" })
  await notesRegion
    .getByRole("listitem")
    .filter({ hasText: "PDF comment" })
    .getByRole("button")
    .first()
    .click()
  await expect(page.getByRole("dialog")).toBeHidden()
  await expect
    .poll(
      () => {
        const location = state.progress.get(book.id)?.location
        return location ? JSON.parse(location).page : null
      },
      { timeout: 10_000 }
    )
    .toBe(1)
})

test("annotation API failures keep reading and preserve dialog input", async ({
  page,
}) => {
  const book = epubBook(FAILURE_EPUB_ID)
  const state = await installMockApi(page, [book])

  await page.route(
    "**/api/catalog/books/*/bookmarks",
    async (route) => {
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ title: "fail" }),
      })
    }
  )

  await page.goto(`/books/${book.id}/read`)
  const readerFrame = page.frameLocator("iframe")
  await expect(
    readerFrame.getByText("First chapter opening text.")
  ).toBeVisible({ timeout: 20_000 })

  await page.getByRole("button", { name: "Bookmarks & notes" }).click()
  const panel = page.getByRole("dialog")
  await expect(panel.getByRole("alert")).toContainText(
    "Could not load bookmarks and notes."
  )
  await expect(
    readerFrame.getByText("First chapter opening text.")
  ).toBeVisible()

  await page.unroute("**/api/catalog/books/*/bookmarks")
  await panel.getByRole("button", { name: "Retry" }).click()
  await expect(panel.getByText("No bookmarks yet.")).toBeVisible()
  await panel.getByRole("button", { name: "Close" }).click()
  await expect(page.getByRole("dialog")).toBeHidden()

  await page.route(
    "**/api/catalog/books/*/notes",
    async (route) => {
      if (route.request().method() !== "POST") {
        await route.fallback()
        return
      }
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ title: "fail" }),
      })
    }
  )

  const frame = childFrame(page)
  expect(await selectTextInFrame(frame, "quick brown fox")).toBe(true)
  const selectionToolbar = page.getByRole("toolbar", {
    name: "Selection actions",
  })
  await expect(selectionToolbar).toBeVisible({ timeout: 10_000 })
  await selectionToolbar.getByRole("button", { name: "Add note" }).click()

  const editor = page.getByRole("dialog")
  await editor.getByLabel("Comment").fill("keep me")
  await editor.getByRole("button", { name: "Save" }).click()
  await expect(editor.getByRole("alert")).toBeVisible()
  await expect(editor.getByLabel("Comment")).toHaveValue("keep me")

  await page.unroute("**/api/catalog/books/*/notes")
  await editor.getByRole("button", { name: "Save" }).click()
  await expect(editor).toBeHidden()
  await expect
    .poll(() => state.bookNotes.get(book.id)?.length ?? 0)
    .toBe(1)
})

test("Highlight save failure keeps popup and visible selection until retry succeeds", async ({
  page,
}) => {
  const book = epubBook(FAILURE_EPUB_ID)
  const state = await installMockApi(page, [book])

  await page.route(
    "**/api/catalog/books/*/notes",
    async (route) => {
      if (route.request().method() !== "POST") {
        await route.fallback()
        return
      }
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ title: "fail" }),
      })
    }
  )

  await page.goto(`/books/${book.id}/read`)
  const readerFrame = page.frameLocator("iframe")
  await expect(
    readerFrame.getByText("First chapter opening text.")
  ).toBeVisible({ timeout: 20_000 })

  const frame = childFrame(page)
  expect(await selectTextInFrame(frame, "quick brown fox")).toBe(true)
  const selectionToolbar = page.getByRole("toolbar", {
    name: "Selection actions",
  })
  await expect(selectionToolbar).toBeVisible({ timeout: 10_000 })
  await expect.poll(() => selectionTextInFrame(frame)).toBe("quick brown fox")

  await selectionToolbar.getByRole("button", { name: "Highlight" }).click()
  await expect(
    page.getByText("Could not save the note.", { exact: true })
  ).toBeVisible()
  await expect(selectionToolbar).toBeVisible()
  await expect.poll(() => selectionTextInFrame(frame)).toBe("quick brown fox")
  expect(state.bookNotes.get(book.id)?.length ?? 0).toBe(0)

  await page.unroute("**/api/catalog/books/*/notes")
  await selectionToolbar.getByRole("button", { name: "Highlight" }).click()
  await expect(selectionToolbar).toBeHidden()
  await expect.poll(() => selectionTextInFrame(frame)).toBe("")
  await expect
    .poll(() => state.bookNotes.get(book.id)?.length ?? 0)
    .toBe(1)
  await expect
    .poll(async () => highlightTexts(frame))
    .toContain("quick brown fox")
})
