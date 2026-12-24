import DOMPurify from "dompurify"

import { READER_MESSAGES } from "@/lib/reader/messages"
import { readerCssVariables } from "@/lib/reader/reader-theme"
import type { ReaderSettings } from "@/lib/reader/types"

const FB2_CSP =
  "default-src 'none'; img-src blob:; style-src 'unsafe-inline'; script-src 'none'; font-src 'self'; connect-src 'none'; media-src 'none'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'"

const ALLOWED_MIME = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
])

const SKIPPED_TAGS = new Set([
  "script",
  "style",
  "binary",
  "description",
  "body",
])

export type ChapterInfo = {
  index: number
  title: string
  plainLength: number
}

export type MappedFb2Document = {
  html: string
  chapters: ChapterInfo[]
  blobUrls: string[]
  noteTexts: Map<string, string>
}

type MapContext = {
  doc: Document
  images: Map<string, string>
  noteText: Map<string, string>
  blobUrls: string[]
}

function getHref(element: Element): string {
  for (const attr of Array.from(element.attributes)) {
    if (attr.localName === "href") {
      return attr.value.trim()
    }
  }
  return ""
}

function collapseWhitespace(value: string) {
  return value.replace(/\s+/g, " ").trim()
}

function titleText(titleEl: Element) {
  const paragraphs = Array.from(titleEl.children).filter(
    (child) => child.localName === "p"
  )
  const raw =
    paragraphs.length > 0
      ? paragraphs.map((p) => p.textContent ?? "").join(" ")
      : titleEl.textContent ?? ""

  return collapseWhitespace(raw).slice(0, 160)
}

function appendInlineChildren(
  source: Node,
  target: Element,
  ctx: MapContext
) {
  for (const child of Array.from(source.childNodes)) {
    appendInlineNode(child, target, ctx)
  }
}

function appendInlineNode(node: Node, target: Element, ctx: MapContext) {
  if (node.nodeType === Node.TEXT_NODE) {
    target.appendChild(ctx.doc.createTextNode(node.textContent ?? ""))
    return
  }

  if (node.nodeType !== Node.ELEMENT_NODE) {
    return
  }

  const element = node as Element
  const name = element.localName

  if (SKIPPED_TAGS.has(name)) {
    return
  }

  if (name === "p") {
    appendInlineChildren(element, target, ctx)
    target.appendChild(ctx.doc.createTextNode(" "))
    return
  }

  const mapped = mapInlineElement(element, ctx)
  if (mapped) {
    target.appendChild(mapped)
  }
}

function mapInlineElement(element: Element, ctx: MapContext): Element | null {
  const name = element.localName

  switch (name) {
    case "emphasis": {
      const el = ctx.doc.createElement("em")
      appendInlineChildren(element, el, ctx)
      return el
    }
    case "strong": {
      const el = ctx.doc.createElement("strong")
      appendInlineChildren(element, el, ctx)
      return el
    }
    case "strikethrough": {
      const el = ctx.doc.createElement("s")
      appendInlineChildren(element, el, ctx)
      return el
    }
    case "sub": {
      const el = ctx.doc.createElement("sub")
      appendInlineChildren(element, el, ctx)
      return el
    }
    case "sup": {
      const el = ctx.doc.createElement("sup")
      appendInlineChildren(element, el, ctx)
      return el
    }
    case "code": {
      const el = ctx.doc.createElement("code")
      appendInlineChildren(element, el, ctx)
      return el
    }
    case "a": {
      return mapAnchor(element, ctx)
    }
    case "image": {
      return mapImage(element, ctx)
    }
    default: {
      const span = ctx.doc.createElement("span")
      appendInlineChildren(element, span, ctx)
      return span
    }
  }
}

function mapAnchor(element: Element, ctx: MapContext): Element {
  const href = getHref(element)
  const type = (element.getAttribute("type") ?? "").toLowerCase()

  if (href.startsWith("#")) {
    const targetId = href.slice(1)

    if (targetId.length > 0 && (type === "note" || ctx.noteText.has(targetId))) {
      const span = ctx.doc.createElement("span")
      span.className = "fb2-note-ref"
      span.setAttribute("role", "button")
      span.setAttribute("tabindex", "0")
      span.setAttribute("data-note-id", targetId)
      appendInlineChildren(element, span, ctx)
      return span
    }

    if (targetId.length > 0) {
      const span = ctx.doc.createElement("span")
      span.className = "fb2-internal-ref"
      span.setAttribute("role", "button")
      span.setAttribute("tabindex", "0")
      span.setAttribute("data-anchor-id", targetId)
      appendInlineChildren(element, span, ctx)
      return span
    }
  }

  const span = ctx.doc.createElement("span")
  appendInlineChildren(element, span, ctx)
  return span
}

function mapImage(element: Element, ctx: MapContext): Element | null {
  const rawHref = getHref(element)
  const id = rawHref.startsWith("#") ? rawHref.slice(1) : rawHref
  const url = ctx.images.get(id)

  if (!url) {
    return null
  }

  const img = ctx.doc.createElement("img")
  img.setAttribute("src", url)
  img.setAttribute("alt", "")
  return img
}

function createHeading(
  level: number,
  titleEl: Element,
  ctx: MapContext
): Element {
  const tag = level <= 0 ? "h2" : level === 1 ? "h3" : "h4"
  const heading = ctx.doc.createElement(tag)

  for (const child of Array.from(titleEl.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      const text = child.textContent ?? ""
      if (text.trim().length > 0) {
        heading.appendChild(ctx.doc.createTextNode(text))
      }
      continue
    }

    if (child.nodeType === Node.ELEMENT_NODE) {
      const el = child as Element
      if (el.localName === "p") {
        if (heading.childNodes.length > 0) {
          heading.appendChild(ctx.doc.createTextNode(" "))
        }
        appendInlineChildren(el, heading, ctx)
      } else {
        appendInlineNode(el, heading, ctx)
      }
    }
  }

  return heading
}

function mapBlockElement(
  element: Element,
  target: Element,
  ctx: MapContext,
  headingDepth: number
) {
  const name = element.localName

  if (SKIPPED_TAGS.has(name)) {
    return
  }

  if (name === "title") {
    target.appendChild(createHeading(headingDepth, element, ctx))
    return
  }

  if (name === "p") {
    const p = ctx.doc.createElement("p")
    appendInlineChildren(element, p, ctx)
    target.appendChild(p)
    return
  }

  if (name === "empty-line") {
    const div = ctx.doc.createElement("div")
    div.className = "fb2-empty-line"
    div.setAttribute("aria-hidden", "true")
    target.appendChild(div)
    return
  }

  if (name === "quote") {
    const blockquote = ctx.doc.createElement("blockquote")
    renderBlockChildren(element, blockquote, ctx, headingDepth)
    target.appendChild(blockquote)
    return
  }

  if (name === "epigraph" || name === "annotation") {
    const blockquote = ctx.doc.createElement("blockquote")
    blockquote.className = "fb2-quote"
    renderBlockChildren(element, blockquote, ctx, headingDepth)
    target.appendChild(blockquote)
    return
  }

  if (name === "poem") {
    const div = ctx.doc.createElement("div")
    div.className = "fb2-poem"
    renderBlockChildren(element, div, ctx, headingDepth)
    target.appendChild(div)
    return
  }

  if (name === "stanza") {
    const div = ctx.doc.createElement("div")
    div.className = "fb2-stanza"
    renderBlockChildren(element, div, ctx, headingDepth)
    target.appendChild(div)
    return
  }

  if (name === "v") {
    const p = ctx.doc.createElement("p")
    p.className = "fb2-verse-line"
    appendInlineChildren(element, p, ctx)
    target.appendChild(p)
    return
  }

  if (name === "section") {
    const div = ctx.doc.createElement("div")
    div.className = "fb2-subsection"
    renderBlockChildren(element, div, ctx, headingDepth + 1)
    target.appendChild(div)
    return
  }

  if (
    name === "emphasis" ||
    name === "strong" ||
    name === "strikethrough" ||
    name === "sub" ||
    name === "sup" ||
    name === "code" ||
    name === "a" ||
    name === "image"
  ) {
    const mapped = mapInlineElement(element, ctx)
    if (mapped) {
      target.appendChild(mapped)
    }
    if (name !== "image" && element.nextSibling) {
      target.appendChild(ctx.doc.createTextNode(" "))
    }
    return
  }

  if (name === "table") {
    const table = ctx.doc.createElement("table")
    renderBlockChildren(element, table, ctx, headingDepth)
    target.appendChild(table)
    return
  }

  if (name === "tr") {
    const tr = ctx.doc.createElement("tr")
    renderBlockChildren(element, tr, ctx, headingDepth)
    target.appendChild(tr)
    return
  }

  if (name === "td" || name === "th") {
    const cell = ctx.doc.createElement(name)
    renderBlockChildren(element, cell, ctx, headingDepth)
    target.appendChild(cell)
    return
  }

  // Unknown container: keep its content without wrapping it in an unknown tag.
  renderBlockChildren(element, target, ctx, headingDepth)
}

function renderBlockChildren(
  source: Element,
  target: Element,
  ctx: MapContext,
  headingDepth: number
) {
  for (const child of Array.from(source.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      const text = child.textContent ?? ""
      if (text.trim().length > 0) {
        target.appendChild(ctx.doc.createTextNode(text))
      }
      continue
    }

    if (child.nodeType === Node.ELEMENT_NODE) {
      mapBlockElement(child as Element, target, ctx, headingDepth)
    }
  }
}

function buildImages(root: Element, ctx: MapContext) {
  for (const child of Array.from(root.children)) {
    if (child.localName !== "binary") {
      continue
    }

    const id = child.getAttribute("id")?.trim()

    if (!id) {
      continue
    }

    const mime = (child.getAttribute("content-type") ?? "").trim().toLowerCase()

    if (!ALLOWED_MIME.has(mime)) {
      continue
    }

    const cleaned = (child.textContent ?? "").replace(/\s+/g, "")

    if (cleaned.length === 0) {
      continue
    }

    let binaryString: string
    try {
      binaryString = atob(cleaned)
    } catch {
      continue
    }

    const bytes = new Uint8Array(binaryString.length)
    for (let i = 0; i < binaryString.length; i += 1) {
      bytes[i] = binaryString.charCodeAt(i)
    }

    if (bytes.byteLength === 0 || typeof URL.createObjectURL !== "function") {
      continue
    }

    try {
      const url = URL.createObjectURL(new Blob([bytes], { type: mime }))
      ctx.images.set(id, url)
      ctx.blobUrls.push(url)
    } catch {
      // Skip an image that the browser cannot turn into a blob URL.
    }
  }
}

function collectNoteTexts(bodies: Element[], mainBody: Element, noteText: Map<string, string>) {
  for (const body of bodies) {
    if (body === mainBody) {
      continue
    }

    for (const element of Array.from(body.querySelectorAll("[id]"))) {
      const id = element.getAttribute("id")
      if (id) {
        noteText.set(id, (element.textContent ?? "").trim().slice(0, 10_000))
      }
    }
  }
}

function significantContent(nodes: Node[]) {
  return nodes.some((node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      return (node.textContent ?? "").trim().length > 0
    }

    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as Element
      if (el.localName === "title") {
        return false
      }
      if (el.localName === "image") {
        return true
      }
      return (el.textContent ?? "").trim().length > 0
    }

    return false
  })
}

export function mapFb2Document(
  xmlDoc: Document,
  options: {
    settings: ReaderSettings
    fallbackTitle?: string
  }
): MappedFb2Document {
  const root = xmlDoc.documentElement
  const doc = document.implementation.createHTMLDocument("fb2-reader")
  const ctx: MapContext = {
    doc,
    images: new Map(),
    noteText: new Map(),
    blobUrls: [],
  }

  buildImages(root, ctx)

  const bodies = Array.from(root.children).filter(
    (child) => child.localName === "body"
  )
  const mainBody =
    bodies.find((body) => !body.hasAttribute("name")) ??
    bodies.find((body) => body.getAttribute("name") === "body") ??
    bodies[0]

  const container = doc.createElement("div")
  const chapters: ChapterInfo[] = []

  if (!mainBody) {
    return {
      html: doc.documentElement.outerHTML,
      chapters,
      blobUrls: ctx.blobUrls,
      noteTexts: ctx.noteText,
    }
  }

  collectNoteTexts(bodies, mainBody, ctx.noteText)

  const bodyTitleEl = Array.from(mainBody.children).find(
    (child) => child.localName === "title"
  )
  const bodyTitle = bodyTitleEl ? titleText(bodyTitleEl) : ""

  const childNodes = Array.from(mainBody.childNodes)
  const firstSectionPos = childNodes.findIndex(
    (node) =>
      node.nodeType === Node.ELEMENT_NODE &&
      (node as Element).localName === "section"
  )
  const preNodes =
    firstSectionPos === -1 ? [] : childNodes.slice(0, firstSectionPos)
  const directSections =
    firstSectionPos === -1
      ? []
      : childNodes
          .slice(firstSectionPos)
          .filter(
            (node): node is Element =>
              node.nodeType === Node.ELEMENT_NODE &&
              (node as Element).localName === "section"
          )

  if (directSections.length === 0) {
    const section = doc.createElement("section")
    section.setAttribute("data-section-index", "0")
    renderBlockChildren(mainBody, section, ctx, 0)
    container.appendChild(section)

    const title = bodyTitle || options.fallbackTitle || "Chapter 1"
    chapters.push({
      index: 0,
      title: title.slice(0, 160),
      plainLength: Math.max(1, (section.textContent ?? "").trim().length),
    })
  } else {
    if (significantContent(preNodes)) {
      const wrapper = doc.createElement("section")
      const index = chapters.length
      wrapper.setAttribute("data-section-index", String(index))

      for (const node of preNodes) {
        if (node.nodeType === Node.ELEMENT_NODE) {
          mapBlockElement(node as Element, wrapper, ctx, 0)
        } else if (
          node.nodeType === Node.TEXT_NODE &&
          (node.textContent ?? "").trim().length > 0
        ) {
          wrapper.appendChild(doc.createTextNode(node.textContent ?? ""))
        }
      }

      container.appendChild(wrapper)
      chapters.push({
        index,
        title: (bodyTitle || "Start").slice(0, 160),
        plainLength: Math.max(1, (wrapper.textContent ?? "").trim().length),
      })
    }

    for (const sourceSection of directSections) {
      const index = chapters.length
      const wrapper = doc.createElement("section")
      wrapper.setAttribute("data-section-index", String(index))
      renderBlockChildren(sourceSection, wrapper, ctx, 0)
      container.appendChild(wrapper)

      const titleEl = Array.from(sourceSection.children).find(
        (child) => child.localName === "title"
      )
      const title = (titleEl ? titleText(titleEl) : "") || `Chapter ${index + 1}`
      chapters.push({
        index,
        title: title.slice(0, 160),
        plainLength: Math.max(1, (wrapper.textContent ?? "").trim().length),
      })
    }
  }

  const rawInner = container.innerHTML
  const sanitized = DOMPurify.sanitize(rawInner, {
    FORBID_TAGS: [
      "script",
      "style",
      "form",
      "input",
      "button",
      "select",
      "textarea",
      "iframe",
      "object",
      "embed",
      "link",
      "meta",
    ],
    FORBID_ATTR: ["style", "srcset", "onload", "onerror", "onclick"],
    ALLOW_DATA_ATTR: true,
    ALLOWED_URI_REGEXP: /^(?:(?:blob):|[^a-z]|[a-z+.-]+(?:[^a-z+.-:]|$))/i,
  })

  const postDoc = new DOMParser().parseFromString(sanitized, "text/html")

  for (const img of Array.from(postDoc.querySelectorAll("img"))) {
    const src = (img.getAttribute("src") ?? "").trim().toLowerCase()
    if (!src.startsWith("blob:")) {
      img.remove()
    }
  }

  for (const anchor of Array.from(postDoc.querySelectorAll("a[href]"))) {
    anchor.removeAttribute("href")
  }

  const safeInner = postDoc.body.innerHTML
  const settings = options.settings
  const cssVars = readerCssVariables(settings)
  const html = `<!DOCTYPE html><html><head><meta http-equiv="Content-Security-Policy" content="${FB2_CSP}"><style id="reader-base">html, body { margin: 0; padding: 0; background: var(--reader-bg); color: var(--reader-text); } body { font-family: var(--reader-font); font-size: var(--reader-font-size); line-height: var(--reader-line-height); max-width: var(--reader-max-width); margin: 0 auto; padding: 1rem; overflow-wrap: break-word; } img { max-width: 100%; height: auto; } a { color: var(--reader-accent); } .fb2-empty-line { height: 0.8em; } .fb2-poem { margin: 1em 0; } .fb2-stanza { margin: 0.8em 0; } .fb2-verse-line { margin: 0; } .fb2-note-ref, .fb2-internal-ref { color: var(--reader-accent); cursor: pointer; text-decoration: underline; } blockquote { margin: 1em 0; padding-left: 1em; border-left: 3px solid var(--reader-muted); }</style><style id="reader-vars">:root { ${cssVars} }</style></head><body>${safeInner}</body></html>`

  return {
    html,
    chapters,
    blobUrls: ctx.blobUrls,
    noteTexts: ctx.noteText,
  }
}

export function buildFb2Toc(chapters: ChapterInfo[]) {
  return chapters.map((chapter) => ({
    label: chapter.title || READER_MESSAGES.contents,
    target: {
      type: "fb2" as const,
      sectionIndex: chapter.index,
      scrollRatio: 0,
    },
    children: [],
  }))
}
