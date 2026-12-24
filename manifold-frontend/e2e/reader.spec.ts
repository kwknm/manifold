import { expect, test } from "@playwright/test"

import {
  READER_VIEWPORT,
  createBrokenEpub,
  createEpub,
  createFb2,
  createPdf,
} from "./fixtures"
import { installMockApi, type MockBook } from "./support/mockApi"

test.use({ viewport: READER_VIEWPORT })

const BOOK_EPUB = "22222222-2222-2222-2222-222222222222"
const BOOK_PDF = "33333333-3333-3333-3333-333333333333"
const BOOK_PDF_ONE = "44444444-4444-4444-4444-444444444444"
const BOOK_FB2 = "55555555-5555-5555-5555-555555555555"
const BOOK_FB2_ZIP = "66666666-6666-6666-6666-666666666666"
const BOOK_BROKEN = "77777777-7777-7777-7777-777777777777"

const epubBook = (id = BOOK_EPUB, malicious = false): MockBook => ({
  id,
  title: malicious ? "Malicious EPUB" : "Test EPUB",
  authors: ["Test Author"],
  ...createEpub({ malicious }),
})

const progressbar = (page: import("@playwright/test").Page) =>
  page.getByRole("progressbar", { name: "Reading progress" })

test("EPUB opens, saves progress and restores it after reload without spurious PUT", async ({
  page,
}) => {
  const book = epubBook()
  const state = await installMockApi(page, [book])

  await page.goto(`/books/${book.id}/read`)

  const frame = page.frameLocator("iframe")
  await expect(
    frame.getByText("First chapter opening text.")
  ).toBeVisible({ timeout: 20_000 })

  const csp = await page
    .locator('meta[http-equiv="Content-Security-Policy"]')
    .getAttribute("content")
  expect(csp).toContain("http://localhost:8333")

  await page.getByRole("button", { name: "Next page" }).click()

  await expect
    .poll(() => state.putBodies.length, { timeout: 10_000 })
    .toBeGreaterThan(0)
  const firstPayload = state.putBodies[0].payload
  expect(firstPayload.locationType).toBe("epub")
  expect(JSON.parse(firstPayload.location)).toMatchObject({ type: "epub" })

  await expect
    .poll(() => state.progress.get(book.id)?.percent ?? 0, {
      timeout: 10_000,
    })
    .toBeGreaterThan(0)

  const storedCfi = JSON.parse(
    state.progress.get(book.id)?.location ?? "{}"
  ).cfi as string
  expect(storedCfi).toContain("epubcfi")

  const putsBeforeReload = state.putBodies.length
  await page.reload()

  await expect
    .poll(
      async () =>
        Number(
          (await progressbar(page).getAttribute("aria-valuenow")) ?? "0"
        ),
      { timeout: 20_000 }
    )
    .toBeGreaterThan(0)

  await page.waitForTimeout(2500)
  expect(state.putBodies.length).toBe(putsBeforeReload)
  expect(state.storageRequests.some((url) => url.includes(book.id))).toBe(true)
})

test("reader sepia is default, settings persist after reload, text is centered and narrower", async ({
  page,
}) => {
  const book = epubBook("22222222-2222-2222-2222-222222222225")
  await installMockApi(page, [book])

  await page.goto(`/books/${book.id}/read`)
  const frame = page.frameLocator("iframe")
  await expect(
    frame.getByText("First chapter opening text.")
  ).toBeVisible({ timeout: 20_000 })

  const childFrame = () =>
    page.frames().find((candidate) => candidate !== page.mainFrame())
  const background = async () =>
    await childFrame()?.evaluate(
      () => getComputedStyle(document.body).backgroundColor
    )
  const foreground = async () =>
    await childFrame()?.evaluate(() => getComputedStyle(document.body).color)
  expect(await background()).toBe("rgb(244, 236, 216)")

  const viewportBox = await page.locator(".epub-container").boundingBox()
  expect(viewportBox?.width ?? 0).toBeLessThanOrEqual(721)
  expect(viewportBox?.width ?? 0).toBeGreaterThanOrEqual(700)
  expect(viewportBox?.x ?? 0).toBeGreaterThan(50)

  await page.getByRole("button", { name: "Settings" }).click()
  await page.getByLabel("Theme").click()
  await page.getByRole("option", { name: "Dark", exact: true }).click()
  await expect
    .poll(background, { timeout: 5000 })
    .toBe("rgb(24, 24, 27)")
  expect(await foreground()).toBe("rgb(228, 228, 231)")

  await page.getByLabel("Theme").click()
  await page.getByRole("option", { name: "Sepia", exact: true }).click()
  await expect
    .poll(background, { timeout: 5000 })
    .toBe("rgb(244, 236, 216)")
  expect(await foreground()).toBe("rgb(63, 50, 34)")

  await page.getByLabel("Theme").click()
  await page.getByRole("option", { name: "Dark", exact: true }).click()
  await expect
    .poll(background, { timeout: 5000 })
    .toBe("rgb(24, 24, 27)")

  await page.reload()
  await expect(
    page.frameLocator("iframe").getByText("First chapter opening text.")
  ).toBeVisible({ timeout: 20_000 })
  expect(await background()).toBe("rgb(24, 24, 27)")
  await page.getByRole("button", { name: "Settings" }).click()
  await expect(page.getByLabel("Theme")).toContainText("Dark")
  await expect(page.getByRole("button", { name: "Fullscreen" })).toHaveCount(0)
})

test("EPUB scripts and external resources are blocked while internal images load", async ({
  page,
}) => {
  const book = epubBook("22222222-2222-2222-2222-222222222223", true)
  await installMockApi(page, [book])
  const externalRequests: string[] = []
  page.on("request", (request) => {
    if (request.url().includes("tracker.invalid")) {
      externalRequests.push(request.url())
    }
  })

  await page.goto(`/books/${book.id}/read`)
  const frame = page.frameLocator("iframe")
  await expect(
    frame.getByText("First chapter opening text.")
  ).toBeVisible({ timeout: 20_000 })

  const childFrame = page
    .frames()
    .find((candidate) => candidate !== page.mainFrame())
  expect(childFrame).toBeTruthy()
  const frameUrl = childFrame?.url() ?? ""
  expect(frameUrl).not.toContain("tracker.invalid")

  const pwned = await childFrame?.evaluate(
    () => (window as unknown as { __pwned?: boolean }).__pwned ?? null
  )
  expect(pwned).toBeNull()
  expect(
    await childFrame?.evaluate(
      () => document.querySelectorAll("script").length
    )
  ).toBe(0)

  await expect
    .poll(
      async () =>
        (await childFrame?.evaluate(() => {
          const image = document.querySelector("img[src^='blob:']")
          return image instanceof HTMLImageElement ? image.naturalWidth : 0
        })) ?? 0,
      { timeout: 10_000 }
    )
    .toBeGreaterThan(0)

  expect(externalRequests).toEqual([])
})

test("PDF renders pages, navigates and stores page progress", async ({
  page,
}) => {
  const book: MockBook = {
    id: BOOK_PDF,
    title: "Test PDF",
    authors: ["PDF Author"],
    ...createPdf(3),
  }
  const state = await installMockApi(page, [book])

  await page.goto(`/books/${book.id}/read`)

  const canvas = page
    .locator("div.h-full.w-full.overflow-hidden canvas")
    .first()
  await expect(canvas).toBeVisible({ timeout: 20_000 })
  const box = await canvas.boundingBox()
  expect(box?.width ?? 0).toBeGreaterThan(50)
  expect(box?.height ?? 0).toBeGreaterThan(50)
  await expect(progressbar(page)).toHaveAttribute("aria-valuenow", "0")

  await page.getByRole("button", { name: "Next page" }).click()
  await expect(progressbar(page)).toHaveAttribute("aria-valuenow", "50", {
    timeout: 10_000,
  })
  await page.getByRole("button", { name: "Next page" }).click()
  await expect(progressbar(page)).toHaveAttribute("aria-valuenow", "100", {
    timeout: 10_000,
  })

  await expect
    .poll(() => state.putBodies.length, { timeout: 10_000 })
    .toBeGreaterThan(0)
  const lastPayload = state.putBodies[state.putBodies.length - 1].payload
  expect(lastPayload.locationType).toBe("pdf")
  expect(JSON.parse(lastPayload.location)).toEqual({ type: "pdf", page: 3 })

  await page.reload()
  await expect(canvas).toBeVisible({ timeout: 20_000 })
  await expect
    .poll(async () => progressbar(page).getAttribute("aria-valuenow"), {
      timeout: 15_000,
    })
    .toBe("100")
})

test("single-page PDF stays at zero until explicitly marked finished", async ({
  page,
}) => {
  const book: MockBook = {
    id: BOOK_PDF_ONE,
    title: "One page PDF",
    authors: ["PDF Author"],
    ...createPdf(1),
  }
  const state = await installMockApi(page, [book])

  await page.goto(`/books/${book.id}/read`)
  await expect(
    page.locator("div.h-full.w-full.overflow-hidden canvas").first()
  ).toBeVisible({ timeout: 20_000 })
  await expect(progressbar(page)).toHaveAttribute("aria-valuenow", "0")

  await page.waitForTimeout(2000)
  expect(state.progress.get(book.id)?.status).not.toBe("finished")

  await page.getByRole("button", { name: "Mark as finished" }).click()
  await expect
    .poll(() => state.progress.get(book.id)?.status, { timeout: 10_000 })
    .toBe("finished")
})

test("FB2 renders chapters, images and note dialog without external requests", async ({
  page,
}) => {
  const book: MockBook = {
    id: BOOK_FB2,
    title: "Test FB2",
    authors: ["Ivan Petrov"],
    ...createFb2(),
  }
  await installMockApi(page, [book])
  const externalRequests: string[] = []
  page.on("request", (request) => {
    if (request.url().includes("tracker.invalid")) {
      externalRequests.push(request.url())
    }
  })

  await page.goto(`/books/${book.id}/read`)
  const frame = page.frameLocator("iframe")
  await expect(frame.getByText("Глава 1")).toBeVisible({ timeout: 20_000 })
  await expect(frame.locator("h3")).toContainText("Вложенная глава")

  const childFrame = page
    .frames()
    .find((candidate) => candidate !== page.mainFrame())
  await expect
    .poll(
      async () =>
        (await childFrame?.evaluate(() => {
          const image = document.querySelector("img[src^='blob:']")
          return image instanceof HTMLImageElement ? image.naturalWidth : 0
        })) ?? 0,
      { timeout: 10_000 }
    )
    .toBeGreaterThan(0)

  await frame.locator("[data-note-id='n1']").click()
  await expect(page.getByText("Текст сноски").first()).toBeVisible()
  expect(externalRequests).toEqual([])
})

test("FB2.ZIP opens and broken EPUB shows an error instead of hanging", async ({
  page,
}) => {
  const zipBook: MockBook = {
    id: BOOK_FB2_ZIP,
    title: "Zipped FB2",
    authors: ["Ivan Petrov"],
    ...createFb2({ zipped: true }),
  }
  await installMockApi(page, [zipBook])

  await page.goto(`/books/${zipBook.id}/read`)
  await expect(
    page.frameLocator("iframe").getByText("Глава 1")
  ).toBeVisible({ timeout: 20_000 })
})

test("library Continue reading and Read entry points work", async ({ page }) => {
  const book = epubBook("22222222-2222-2222-2222-222222222224")
  const state = await installMockApi(page, [book])

  await page.goto(`/books/${book.id}/read`)
  await expect(
    page.frameLocator("iframe").getByText("First chapter opening text.")
  ).toBeVisible({ timeout: 20_000 })
  await page.getByRole("button", { name: "Next page" }).click()
  await expect
    .poll(() => state.progress.get(book.id)?.status, { timeout: 10_000 })
    .toBe("reading")

  await page.goto("/")
  const section = page.getByRole("region", { name: "Continue reading" })
  await expect(section).toBeVisible({ timeout: 15_000 })
  await expect(section).toContainText("Test EPUB")

  await page.goto(`/books/${book.id}`)
  await expect(page.getByText("EPUB", { exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Read", exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/books/${book.id}/read$`))
  await expect(
    page.frameLocator("iframe").getByText("First chapter opening text.")
  ).toBeVisible({ timeout: 20_000 })

  await page.goto("/")
  await page
    .getByRole("button", { name: `Actions for ${book.title}` })
    .click()
  await page.getByRole("menuitem", { name: "Read", exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/books/${book.id}/read$`))
})

test("broken EPUB shows a clear error with a back button", async ({ page }) => {
  const book: MockBook = {
    id: BOOK_BROKEN,
    title: "Broken EPUB",
    authors: ["Nobody"],
    ...createBrokenEpub(),
  }
  await installMockApi(page, [book])

  await page.goto(`/books/${book.id}/read`)

  await expect(
    page.getByText(
      "This EPUB file is damaged or is not a valid EPUB book."
    )
  ).toBeVisible({ timeout: 15_000 })
  await expect(
    page.getByRole("button", { name: "Back to book" })
  ).toBeVisible()
})
