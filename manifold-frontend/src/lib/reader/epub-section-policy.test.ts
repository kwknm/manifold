import { describe, expect, it } from "vitest"

import {
  cleanSectionMarkup,
  stripRemoteCss,
} from "@/lib/reader/epub-section-policy"

const parse = (html: string) => new DOMParser().parseFromString(html, "text/html")

describe("stripRemoteCss", () => {
  it("removes @import forms and remote urls while keeping allowed resources", () => {
    const css = `
      @import "https://tracker.invalid/x.css";
      @import url('https://tracker.invalid/y.css');
      @import url(https://tracker.invalid/z.css);
      .a { background: url("blob:abc"); color: red; }
      .b { background: URL(https://tracker.invalid/a.png); }
      .c { background: url(  'data:image/png;base64,AAAA' ); }
      .d { background: url(../images/a.png); }
    `
    const cleaned = stripRemoteCss(css)
    expect(cleaned).not.toContain("@import")
    expect(cleaned).not.toContain("tracker.invalid")
    expect(cleaned).toContain('url("blob:abc")')
    expect(cleaned).toContain("data:image/png;base64,AAAA")
    expect(cleaned).toContain('url("")')
  })
})

describe("cleanSectionMarkup", () => {
  it("keeps blob stylesheets and images, removes active and external content", () => {
    const markup = `<!DOCTYPE html><html><head>
      <link rel="stylesheet" href="blob:style-1">
      <link rel="stylesheet" href="https://tracker.invalid/x.css">
      <link rel="preconnect" href="https://tracker.invalid">
      <meta http-equiv="refresh" content="0;url=https://tracker.invalid">
      <style>.x { background: url(https://tracker.invalid/a.png); }</style>
    </head><body>
      <script>window.__pwned = 1;</script>
      <iframe src="https://tracker.invalid/frame"></iframe>
      <form action="https://tracker.invalid"><input></form>
      <img id="local" src="blob:image-1" onload="alert(1)" srcset="https://tracker.invalid/a.png 2x">
      <img id="remote" src="https://tracker.invalid/a.png">
      <img id="data" src="data:image/png;base64,AAAA">
      <img id="svgdata" src="data:image/svg+xml;base64,AAAA">
      <a id="internal" href="Text/ch2.xhtml#s3" target="_blank">next</a>
      <a id="anchor" href="#note1">note</a>
      <a id="external" href="https://tracker.invalid">external</a>
      <a id="js" href="javascript:alert(1)">js</a>
      <div id="styled" style="background: url('https://tracker.invalid/b.png')">x</div>
    </body></html>`

    const cleaned = cleanSectionMarkup(markup)
    const doc = parse(cleaned)

    const firstHeadChild = doc.head.firstElementChild
    expect(firstHeadChild?.tagName).toBe("META")
    expect(firstHeadChild?.getAttribute("http-equiv")).toBe(
      "Content-Security-Policy"
    )
    expect(firstHeadChild?.getAttribute("content")).toContain("script-src 'none'")
    expect(firstHeadChild?.getAttribute("content")).toContain("img-src blob: data:")

    expect(doc.querySelectorAll("script")).toHaveLength(0)
    expect(doc.querySelectorAll("iframe")).toHaveLength(0)
    expect(doc.querySelectorAll("form")).toHaveLength(0)
    expect(doc.querySelectorAll("meta[http-equiv]")).toHaveLength(1)

    const links = Array.from(doc.querySelectorAll("link"))
    expect(links).toHaveLength(1)
    expect(links[0].getAttribute("href")).toBe("blob:style-1")

    const local = doc.getElementById("local")
    expect(local?.getAttribute("src")).toBe("blob:image-1")
    expect(local?.hasAttribute("onload")).toBe(false)
    expect(local?.hasAttribute("srcset")).toBe(false)
    expect(doc.getElementById("remote")?.hasAttribute("src")).toBe(false)
    expect(doc.getElementById("data")?.getAttribute("src")).toBeTruthy()
    expect(doc.getElementById("svgdata")?.hasAttribute("src")).toBe(false)

    const internal = doc.getElementById("internal")
    expect(internal?.getAttribute("href")).toBe("Text/ch2.xhtml#s3")
    expect(internal?.hasAttribute("target")).toBe(false)
    expect(doc.getElementById("anchor")?.getAttribute("href")).toBe("#note1")
    expect(doc.getElementById("external")?.hasAttribute("href")).toBe(false)
    expect(doc.getElementById("js")?.hasAttribute("href")).toBe(false)

    const styleText = doc.querySelector("style")?.textContent ?? ""
    expect(styleText).not.toContain("tracker.invalid")
    expect(doc.getElementById("styled")?.getAttribute("style")).toContain('url("")')
  })
})
