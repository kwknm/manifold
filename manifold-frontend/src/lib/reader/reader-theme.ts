import type { ReaderSettings } from "@/lib/reader/types"

export type ReaderPalette = {
  background: string
  text: string
  muted: string
  accent: string
}

export const READER_PALETTES: Record<ReaderSettings["theme"], ReaderPalette> = {
  light: {
    background: "#ffffff",
    text: "#1c1917",
    muted: "#78716c",
    accent: "#b45309",
  },
  sepia: {
    background: "#f4ecd8",
    text: "#3f3222",
    muted: "#8a785d",
    accent: "#9a5b13",
  },
  dark: {
    background: "#18181b",
    text: "#e4e4e7",
    muted: "#a1a1aa",
    accent: "#f59e0b",
  },
}

export function fontFamilyCss(settings: ReaderSettings) {
  if (settings.fontFamily === "georgia") {
    return 'Georgia, "Times New Roman", serif'
  }

  return settings.fontFamily === "serif"
    ? '"Times New Roman", Times, serif'
    : 'system-ui, -apple-system, "Segoe UI", sans-serif'
}

export function readerCssVariables(settings: ReaderSettings) {
  const palette = READER_PALETTES[settings.theme]

  return [
    `--reader-bg: ${palette.background}`,
    `--reader-text: ${palette.text}`,
    `--reader-muted: ${palette.muted}`,
    `--reader-accent: ${palette.accent}`,
    `--reader-font: ${fontFamilyCss(settings)}`,
    `--reader-font-size: ${settings.fontSize}px`,
    `--reader-line-height: ${settings.lineHeight}`,
    `--reader-max-width: ${settings.maxWidth}px`,
  ].join("; ")
}

export function buildReaderBaseCss(settings: ReaderSettings) {
  const palette = READER_PALETTES[settings.theme]

  return `
html, body {
  background-color: ${palette.background} !important;
  color: ${palette.text} !important;
}
body {
  font-family: ${fontFamilyCss(settings)} !important;
  font-size: ${settings.fontSize}px !important;
  line-height: ${settings.lineHeight} !important;
  max-width: ${settings.maxWidth}px;
  margin: 0 auto;
  padding: 1rem;
  overflow-wrap: break-word;
  box-sizing: border-box;
}
p, div, span, li, blockquote, h1, h2, h3, h4, h5, h6, td, th {
  color: ${palette.text} !important;
}
img { max-width: 100%; height: auto; }
a { color: ${palette.accent} !important; }
.fb2-empty-line { height: 0.8em; }
.fb2-poem { margin: 1em 0; }
.fb2-stanza { margin: 0.8em 0; }
.fb2-verse-line { margin: 0; }
.fb2-note-ref { color: ${palette.accent}; cursor: pointer; text-decoration: underline; }
blockquote { margin: 1em 0; padding-left: 1em; border-left: 3px solid ${palette.muted}; }
`
}
