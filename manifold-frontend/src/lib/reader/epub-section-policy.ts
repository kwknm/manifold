const REMOVED_TAGS = [
  "script",
  "iframe",
  "frame",
  "frameset",
  "object",
  "embed",
  "applet",
  "base",
  "form",
  "input",
  "select",
  "textarea",
  "button",
  "meta",
].join(",")

export const READER_SECTION_CSP =
  "default-src 'none'; img-src blob: data:; font-src blob: data:; style-src 'unsafe-inline' blob: data:; script-src 'none'; connect-src 'none'; media-src blob: data:; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'"

const DATA_IMAGE_PATTERN = /^data:image\/(?:jpeg|png|gif|webp)[;,]/
const URL_FUNCTION_PATTERN = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi
const IMPORT_PATTERN = /@import[^;{}]*(?:;|$)/gi

function isAllowedResourceUrl(rawValue: string) {
  const value = rawValue.trim().toLowerCase()
  return value.startsWith("blob:") || DATA_IMAGE_PATTERN.test(value)
}

export function stripRemoteCss(cssText: string): string {
  const withoutImports = cssText.replace(IMPORT_PATTERN, "")

  return withoutImports.replace(URL_FUNCTION_PATTERN, (match, dq, sq, bare) => {
    const value = (dq ?? sq ?? bare ?? "") as string

    if (isAllowedResourceUrl(value)) {
      return match
    }

    return 'url("")'
  })
}

function removeElement(element: Element) {
  element.remove()
}

export function cleanSectionMarkup(markup: string): string {
  const doc = new DOMParser().parseFromString(markup, "text/html")

  for (const element of Array.from(doc.querySelectorAll(REMOVED_TAGS))) {
    removeElement(element)
  }

  for (const link of Array.from(doc.querySelectorAll("link"))) {
    const relTokens = (link.getAttribute("rel") ?? "")
      .toLowerCase()
      .split(/\s+/)
    const href = (link.getAttribute("href") ?? "").trim().toLowerCase()
    const isLocalStylesheet =
      relTokens.includes("stylesheet") && href.startsWith("blob:")

    if (!isLocalStylesheet) {
      link.remove()
    }
  }

  for (const style of Array.from(doc.querySelectorAll("style"))) {
    style.textContent = stripRemoteCss(style.textContent ?? "")
  }

  for (const element of Array.from(doc.querySelectorAll("*"))) {
    for (const attr of Array.from(element.attributes)) {
      const name = attr.name.toLowerCase()

      if (name.startsWith("on") || name === "srcdoc" || name === "srcset") {
        attr.ownerElement?.removeAttributeNode(attr)
        continue
      }

      if (name === "target" && element.localName === "a") {
        attr.ownerElement?.removeAttributeNode(attr)
        continue
      }

      if (
        name === "src" ||
        name === "poster" ||
        name === "data" ||
        name === "background"
      ) {
        if (!isAllowedResourceUrl(attr.value)) {
          attr.ownerElement?.removeAttributeNode(attr)
        }
        continue
      }

      if (name === "style") {
        const cleaned = stripRemoteCss(attr.value)
        if (cleaned.trim().length === 0) {
          attr.ownerElement?.removeAttributeNode(attr)
        } else {
          attr.value = cleaned
        }
        continue
      }

      if (attr.localName === "href") {
        const value = attr.value.trim().toLowerCase()

        if (
          value.startsWith("javascript:") ||
          value.startsWith("vbscript:") ||
          value.startsWith("data:text/html")
        ) {
          attr.ownerElement?.removeAttributeNode(attr)
          continue
        }

        if (
          element.localName === "a" &&
          (value.startsWith("http:") ||
            value.startsWith("https:") ||
            value.startsWith("//"))
        ) {
          attr.ownerElement?.removeAttributeNode(attr)
        }
      }
    }
  }

  let head = doc.head

  if (!head) {
    head = doc.createElement("head")
    doc.documentElement.insertBefore(head, doc.documentElement.firstChild)
  }

  const cspMeta = doc.createElement("meta")
  cspMeta.setAttribute("http-equiv", "Content-Security-Policy")
  cspMeta.setAttribute("content", READER_SECTION_CSP)
  head.insertBefore(cspMeta, head.firstChild)

  return `<!DOCTYPE html>${doc.documentElement.outerHTML}`
}
