import { afterEach, describe, expect, it, vi } from "vitest"

import { READER_MESSAGES } from "@/lib/reader/messages"
import { DEFAULT_READER_SETTINGS } from "@/lib/reader/settings-storage"
import { decodeFb2Bytes } from "@/lib/reader/fb2/fb2-decode"
import {
  buildFb2Toc,
  mapFb2Document,
} from "@/lib/reader/fb2/fb2-map"
import {
  extractFb2FromZip,
  isZipSignature,
  selectFb2Entry,
} from "@/lib/reader/fb2/fb2-zip"
import { strToU8, zipSync } from "fflate"

const cp1251 = {
  П: 0xcf,
  р: 0xf0,
  и: 0xe8,
  в: 0xe2,
  е: 0xe5,
  т: 0xf2,
} as const

function encodeCp1251(text: string) {
  const bytes: number[] = []
  for (const char of text) {
    const code = char.charCodeAt(0)
    if (code < 128) {
      bytes.push(code)
    } else if (char in cp1251) {
      bytes.push(cp1251[char as keyof typeof cp1251])
    } else {
      bytes.push(0x3f)
    }
  }
  return new Uint8Array(bytes)
}

function toUtf16Le(xml: string) {
  const bytes = new Uint8Array(2 + xml.length * 2)
  bytes[0] = 0xff
  bytes[1] = 0xfe
  for (let i = 0; i < xml.length; i += 1) {
    const code = xml.charCodeAt(i)
    bytes[2 + i * 2] = code & 0xff
    bytes[2 + i * 2 + 1] = code >> 8
  }
  return bytes
}

const parseXml = (xml: string) =>
  new DOMParser().parseFromString(xml, "application/xml")

const fb2Xml = (body: string, binaries = "") => `<?xml version="1.0" encoding="utf-8"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.w3.org/1999/xlink">
  <description><title-info><book-title>Book title</book-title></title-info></description>
  <body>
    ${body}
  </body>
  <body name="notes">
    <section id="n1">
      <title><p>1</p></title>
      <p>Текст сноски &lt;script&gt;alert(1)&lt;/script&gt;</p>
    </section>
  </body>
  ${binaries}
</FictionBook>`

describe("fb2-decode", () => {
  it("reads windows-1251 XML declared in its header", () => {
    const asciiPrefix = new TextEncoder().encode(
      '<?xml version="1.0" encoding="windows-1251"?><FictionBook><description><title-info><book-title>'
    )
    const title = encodeCp1251("Привет")
    const asciiSuffix = new TextEncoder().encode(
      "</book-title></title-info></description></FictionBook>"
    )
    const bytes = new Uint8Array(asciiPrefix.length + title.length + asciiSuffix.length)
    bytes.set(asciiPrefix, 0)
    bytes.set(title, asciiPrefix.length)
    bytes.set(asciiSuffix, asciiPrefix.length + title.length)

    const doc = decodeFb2Bytes(bytes)
    expect(doc.documentElement.localName).toBe("FictionBook")
    expect(doc.getElementsByTagName("book-title")[0]?.textContent).toBe("Привет")
  })

  it("reads UTF-8 BOM and UTF-16LE BOM input", () => {
    const xml = '<FictionBook><description><book-title>Книга</book-title></description></FictionBook>'
    const utf8 = new TextEncoder().encode(xml)
    const withBom = new Uint8Array(3 + utf8.length)
    withBom.set([0xef, 0xbb, 0xbf], 0)
    withBom.set(utf8, 3)
    expect(decodeFb2Bytes(withBom).documentElement.localName).toBe("FictionBook")

    const utf16 = toUtf16Le(xml)
    const decoded = decodeFb2Bytes(utf16)
    expect(decoded.getElementsByTagName("book-title")[0]?.textContent).toBe("Книга")
  })

  it("rejects unsupported declarations and broken XML", () => {
    const unsupported = new TextEncoder().encode(
      '<?xml version="1.0" encoding="unknown-cp999"?><FictionBook/>'
    )
    expect(() => decodeFb2Bytes(unsupported)).toThrow(
      READER_MESSAGES.encodingUnsupported
    )

    expect(() =>
      decodeFb2Bytes(new TextEncoder().encode("<FictionBook><body>"))
    ).toThrow(READER_MESSAGES.fb2Corrupt)

    expect(() =>
      decodeFb2Bytes(new TextEncoder().encode("<NotFictionBook/>"))
    ).toThrow(READER_MESSAGES.fb2NotFb2)
  })
})

describe("fb2-map", () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it("maps chapters, nested sections, notes, links and images safely", () => {
    let objectUrlCounter = 0
    const createObjectURL = vi.fn(() => `blob:mock-${++objectUrlCounter}`)
    const revokeObjectURL = vi.fn()
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL,
      revokeObjectURL,
    })

    const xml = fb2Xml(
      `<section id="c1">
        <title><p>Глава 1</p></title>
        <p>Текст <emphasis>курсив</emphasis> <strong>жирный</strong></p>
        <empty-line/>
        <section><title><p>Подглава</p></title><p>Вложенный текст</p></section>
        <image l:href="#img1"/>
        <image l:href="#imgSvg"/>
        <image l:href="#imgBad"/>
        <p>
          <a type="note" l:href="#n1">1</a>
          <a l:href="https://evil.invalid">evil</a>
          <a l:href="#anchor1">anchor</a>
        </p>
        <script>window.__pwned = 1</script>
        <p onclick="alert(1)" style="color:red">safe text</p>
      </section>`,
      `<binary id="img1" content-type="image/png">${btoa("fake-png-bytes")}</binary>
       <binary id="imgSvg" content-type="image/svg+xml">${btoa("<svg/>")}</binary>
       <binary id="imgBad" content-type="image/jpeg">!!!not-base64!!!</binary>`
    )

    const mapped = mapFb2Document(parseXml(xml), {
      settings: DEFAULT_READER_SETTINGS,
      fallbackTitle: "Fallback",
    })

    expect(mapped.chapters).toHaveLength(1)
    expect(mapped.chapters[0]).toMatchObject({
      index: 0,
      title: "Глава 1",
    })
    expect(mapped.blobUrls).toEqual(["blob:mock-1"])
    expect(mapped.noteTexts.get("n1")).toContain("<script>alert(1)</script>")
    expect(buildFb2Toc(mapped.chapters)[0]).toMatchObject({
      label: "Глава 1",
      target: { type: "fb2", sectionIndex: 0, scrollRatio: 0 },
    })

    const out = new DOMParser().parseFromString(mapped.html, "text/html")
    const heading = out.querySelector("h2")
    expect(heading?.textContent).toBe("Глава 1")
    expect(heading?.querySelector("p")).toBeNull()
    expect(out.querySelector("h3")?.textContent).toBe("Подглава")
    expect(out.querySelector(".fb2-subsection")).not.toBeNull()
    expect(out.querySelector("em")?.textContent).toBe("курсив")
    expect(out.querySelector("strong")?.textContent).toBe("жирный")
    expect(out.querySelector(".fb2-empty-line")).not.toBeNull()

    const mainSection = out.querySelector("section[data-section-index='0']")
    expect(mainSection?.textContent).not.toContain("Текст сноски")
    const images = Array.from(out.querySelectorAll("img"))
    expect(images).toHaveLength(1)
    expect(images[0].getAttribute("src")).toBe("blob:mock-1")
    expect(out.body.textContent).not.toContain("fake-png-bytes")

    const noteRef = out.querySelector("[data-note-id='n1']")
    expect(noteRef?.tagName).toBe("SPAN")
    expect(noteRef?.hasAttribute("href")).toBe(false)
    const anchorRef = out.querySelector("[data-anchor-id='anchor1']")
    expect(anchorRef?.tagName).toBe("SPAN")
    expect(out.querySelector("a")).toBeNull()
    expect(out.querySelector("script")).toBeNull()
    expect(out.body.innerHTML).not.toContain("onclick")
    expect(out.body.innerHTML).not.toContain("style=")
    expect(mapped.html).toContain("Content-Security-Policy")
    expect(mapped.html).toContain("script-src 'none'")
  })

  it("creates a synthetic chapter for content before the first section", () => {
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL: vi.fn(() => "blob:mock-1"),
      revokeObjectURL: vi.fn(),
    })
    const xml = fb2Xml(
      `<p>Preamble</p><section><title><p>Chapter A</p></title><p>Body</p></section>`
    )

    const mapped = mapFb2Document(parseXml(xml), {
      settings: DEFAULT_READER_SETTINGS,
    })

    expect(mapped.chapters.map((c) => c.title)).toEqual(["Start", "Chapter A"])
    const out = new DOMParser().parseFromString(mapped.html, "text/html")
    expect(out.querySelector("section[data-section-index='0']")?.textContent).toContain(
      "Preamble"
    )
    expect(out.querySelector("section[data-section-index='1']")).not.toBeNull()
  })
})

describe("fb2-zip", () => {
  it("extracts only the fb2 entry from an archive with other files", async () => {
    const zip = zipSync({
      "readme.txt": strToU8("not a book"),
      "cover.png": new Uint8Array([1, 2, 3]),
      "book.fb2": strToU8("<FictionBook>hello</FictionBook>"),
    })

    expect(isZipSignature(zip)).toBe(true)
    const extracted = await extractFb2FromZip(zip)
    expect(new TextDecoder().decode(extracted)).toContain("FictionBook")
  })

  it("selects the first .fb2 entry case-insensitively", () => {
    const infos = [
      { name: "readme.txt", originalSize: 10 },
      { name: "BOOK.FB2", originalSize: 20 },
      { name: "other.fb2", originalSize: 30 },
    ] as unknown as Parameters<typeof selectFb2Entry>[0]
    expect(selectFb2Entry(infos)?.name).toBe("BOOK.FB2")
  })

  it("rejects archives without fb2 entries, too many entries and corrupt data", async () => {
    const noFb2 = zipSync({ "readme.txt": strToU8("x") })
    await expect(extractFb2FromZip(noFb2)).rejects.toThrow(
      READER_MESSAGES.fb2EntryMissing
    )

    const many: Record<string, Uint8Array> = {}
    for (let i = 0; i < 513; i += 1) {
      many[`entry-${i}.txt`] = new Uint8Array(0)
    }
    const tooMany = zipSync(many)
    await expect(extractFb2FromZip(tooMany)).rejects.toThrow(
      READER_MESSAGES.fb2TooManyEntries
    )

    await expect(
      extractFb2FromZip(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0, 0]))
    ).rejects.toThrow(READER_MESSAGES.fb2ArchiveCorrupt)

    const emptyFb2 = zipSync({ "empty.fb2": new Uint8Array(0) })
    await expect(extractFb2FromZip(emptyFb2)).rejects.toThrow(
      READER_MESSAGES.fb2TooLarge
    )
  })
})
