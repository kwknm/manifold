import { strToU8, zipSync } from "fflate"

export type BookFixture = {
  fileName: string
  contentType: string
  bytes: Uint8Array
}

const PIXEL_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lK3Q6wAAAABJRU5ErkJggg=="

export const pixelPngBytes = () => {
  const binary = atob(PIXEL_PNG_BASE64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

export function createEpub(options: { malicious?: boolean } = {}): BookFixture {
  const paragraphs = Array.from(
    { length: 24 },
    (_, index) =>
      `<p>Paragraph ${index + 1}. The quick brown fox jumps over the lazy dog while reading an EPUB book in the browser reader.</p>`
  ).join("")

  const malicious = options.malicious
    ? `<script>window.parent.__pwned = true; window.__pwned = true;</script>
       <img src="https://tracker.invalid/pixel.png" alt="" />
       <p onclick="window.__pwned = true">unsafe attributes stripped</p>`
    : ""

  const chapter1 = `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml">
<head><title>Chapter One</title><link rel="stylesheet" href="style.css" /></head>
<body>
  <h1>Chapter One</h1>
  ${malicious}
  <p>First chapter opening text.</p>
  ${paragraphs}
  <p><img id="local-image" src="images/pixel.png" alt="" /></p>
  <p><a href="chapter2.xhtml">Go to chapter two</a></p>
</body>
</html>`

  const chapter2 = `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml">
<head><title>Chapter Two</title></head>
<body>
  <h1>Chapter Two</h1>
  <p>Second chapter text for navigation.</p>
  ${paragraphs}
</body>
</html>`

  const opf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="bookid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>Test EPUB</dc:title>
    <dc:language>en</dc:language>
    <dc:identifier id="bookid">test-epub-1</dc:identifier>
  </metadata>
  <manifest>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml" />
    <item id="chapter1" href="chapter1.xhtml" media-type="application/xhtml+xml" />
    <item id="chapter2" href="chapter2.xhtml" media-type="application/xhtml+xml" />
    <item id="style" href="style.css" media-type="text/css" />
    <item id="img" href="images/pixel.png" media-type="image/png" />
  </manifest>
  <spine toc="ncx">
    <itemref idref="chapter1" />
    <itemref idref="chapter2" />
  </spine>
</package>`

  const ncx = `<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head><meta name="dtb:uid" content="test-epub-1" /></head>
  <docTitle><text>Test EPUB</text></docTitle>
  <navMap>
    <navPoint id="np1" playOrder="1">
      <navLabel><text>Chapter One</text></navLabel>
      <content src="chapter1.xhtml" />
      <navPoint id="np1-1" playOrder="2">
        <navLabel><text>Subsection</text></navLabel>
        <content src="chapter1.xhtml#sub" />
      </navPoint>
    </navPoint>
    <navPoint id="np2" playOrder="3">
      <navLabel><text>Chapter Two</text></navLabel>
      <content src="chapter2.xhtml" />
    </navPoint>
  </navMap>
</ncx>`

  const zip = zipSync({
    mimetype: [strToU8("application/epub+zip"), { level: 0 }],
    "META-INF/container.xml": strToU8(
      `<?xml version="1.0" encoding="utf-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml" />
  </rootfiles>
</container>`
    ),
    "OEBPS/content.opf": strToU8(opf),
    "OEBPS/toc.ncx": strToU8(ncx),
    "OEBPS/chapter1.xhtml": strToU8(chapter1),
    "OEBPS/chapter2.xhtml": strToU8(chapter2),
    "OEBPS/style.css": strToU8(
      `body { font-family: serif; } @import "https://tracker.invalid/x.css";`
    ),
    "OEBPS/images/pixel.png": pixelPngBytes(),
  })

  return {
    fileName: options.malicious ? "malicious.epub" : "test.epub",
    contentType: "application/epub+zip",
    bytes: zip,
  }
}

export function createBrokenEpub(): BookFixture {
  return {
    fileName: "broken.epub",
    contentType: "application/epub+zip",
    bytes: new Uint8Array([0x50, 0x4b, 3, 4, 1, 2, 3, 4, 5, 6, 7, 8]),
  }
}

export function createPdf(pageCount = 3): BookFixture {
  const objects: string[] = []
  const pageObjectIds: number[] = []
  const contentObjectIds: number[] = []

  const firstContentId = 4
  for (let i = 0; i < pageCount; i += 1) {
    contentObjectIds.push(firstContentId + i * 2)
  }
  const fontId = firstContentId + pageCount * 2
  const pagesId = fontId + 1

  const pageStart = 3
  for (let i = 0; i < pageCount; i += 1) {
    pageObjectIds.push(pageStart + i * 2)
  }

  objects[1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`
  objects[pagesId] = `<< /Type /Pages /Kids [${pageObjectIds
    .map((id) => `${id} 0 R`)
    .join(" ")}] /Count ${pageCount} >>`
  objects[fontId] = `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>`

  for (let i = 0; i < pageCount; i += 1) {
    const pageId = pageObjectIds[i]
    const contentId = contentObjectIds[i]
    const stream = `BT /F1 24 Tf 72 720 Td (Page ${i + 1}) Tj ET`
    objects[contentId] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`
    objects[pageId] = `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${contentId} 0 R >>`
  }

  let pdf = "%PDF-1.4\n"
  const offsets: number[] = []
  for (let id = 1; id < objects.length; id += 1) {
    offsets[id] = pdf.length
    pdf += `${id} 0 obj\n${objects[id]}\nendobj\n`
  }
  const xrefOffset = pdf.length
  pdf += `xref\n0 ${objects.length}\n0000000000 65535 f \n`
  for (let id = 1; id < objects.length; id += 1) {
    pdf += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`
  }
  pdf += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`

  return {
    fileName: pageCount === 1 ? "one-page.pdf" : "test.pdf",
    contentType: "application/pdf",
    bytes: strToU8(pdf),
  }
}

export function createFb2(options: { zipped?: boolean } = {}): BookFixture {
  const pngBase64 = PIXEL_PNG_BASE64
  const xml = `<?xml version="1.0" encoding="utf-8"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.w3.org/1999/xlink">
  <description>
    <title-info>
      <book-title>Test FB2</book-title>
      <author><first-name>Ivan</first-name><last-name>Petrov</last-name></author>
    </title-info>
  </description>
  <body>
    <title><p>Test FB2</p></title>
    <section>
      <title><p>Глава 1</p></title>
      <p>Первый абзац книги. <emphasis>Курсив</emphasis> и <strong>жирный</strong>.</p>
      <empty-line/>
      <p><image l:href="#img1" /></p>
      <p><a type="note" l:href="#n1">1</a> сноска и <a l:href="https://tracker.invalid">внешняя ссылка</a>.</p>
      <p>${"Текст главы для прокрутки. ".repeat(120)}</p>
      <section>
        <title><p>Вложенная глава</p></title>
        <p>Вложенный текст.</p>
      </section>
    </section>
    <section>
      <title><p>Глава 2</p></title>
      <p>${"Второй раздел книги. ".repeat(160)}</p>
    </section>
  </body>
  <body name="notes">
    <section id="n1">
      <title><p>1</p></title>
      <p>Текст сноски &lt;script&gt;alert(1)&lt;/script&gt;</p>
    </section>
  </body>
  <binary id="img1" content-type="image/png">${pngBase64}</binary>
</FictionBook>`

  if (options.zipped) {
    const zip = zipSync({
      "readme.txt": strToU8("ignored"),
      "book.fb2": strToU8(xml),
    })
    return {
      fileName: "test.fb2.zip",
      contentType: "application/x-fictionbook+xml",
      bytes: zip,
    }
  }

  return {
    fileName: "test.fb2",
    contentType: "application/x-fictionbook+xml",
    bytes: strToU8(xml),
  }
}

export function createBrokenFb2(): BookFixture {
  return {
    fileName: "broken.fb2",
    contentType: "application/x-fictionbook+xml",
    bytes: strToU8("<FictionBook><body>"),
  }
}

export const READER_VIEWPORT = { width: 1280, height: 900 }
