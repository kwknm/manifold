import { z } from "zod"

import type { ReaderSettings } from "@/lib/reader/types"

const SETTINGS_KEY = "manifold:reader:settings:v1"

export const DEFAULT_READER_SETTINGS: ReaderSettings = {
  theme: "sepia",
  fontFamily: "georgia",
  fontSize: 18,
  lineHeight: 1.6,
  maxWidth: 720,
  flow: "paginated",
  zoomMode: "fitWidth",
}

const settingsSchema = z.object({
  theme: z.enum(["light", "sepia", "dark"]).catch("sepia"),
  fontFamily: z.enum(["georgia", "serif", "sans"]).catch("georgia"),
  fontSize: z.number().catch(18),
  lineHeight: z.number().catch(1.6),
  maxWidth: z.number().catch(720),
  flow: z.enum(["paginated", "scrolled"]).catch("paginated"),
  zoomMode: z.enum(["fitWidth", "fitPage"]).catch("fitWidth"),
})

function clamp(value: number, min: number, max: number) {
  if (!Number.isFinite(value)) {
    return min
  }

  return Math.min(max, Math.max(min, value))
}

export function normalizeSettings(
  settings: Partial<ReaderSettings>
): ReaderSettings {
  return {
    theme: settings.theme ?? DEFAULT_READER_SETTINGS.theme,
    fontFamily: settings.fontFamily ?? DEFAULT_READER_SETTINGS.fontFamily,
    fontSize: clamp(settings.fontSize ?? DEFAULT_READER_SETTINGS.fontSize, 14, 28),
    lineHeight: clamp(
      settings.lineHeight ?? DEFAULT_READER_SETTINGS.lineHeight,
      1.2,
      2.2
    ),
    maxWidth: clamp(
      settings.maxWidth ?? DEFAULT_READER_SETTINGS.maxWidth,
      480,
      1000
    ),
    flow: settings.flow ?? DEFAULT_READER_SETTINGS.flow,
    zoomMode: settings.zoomMode ?? DEFAULT_READER_SETTINGS.zoomMode,
  }
}

export function loadSettings(): ReaderSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)

    if (!raw) {
      return { ...DEFAULT_READER_SETTINGS }
    }

    const parsedJson: unknown = JSON.parse(raw)
    const parsed = settingsSchema.safeParse(parsedJson)

    if (!parsed.success) {
      return { ...DEFAULT_READER_SETTINGS }
    }

    return normalizeSettings(parsed.data)
  } catch {
    return { ...DEFAULT_READER_SETTINGS }
  }
}

export function saveSettings(settings: ReaderSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(normalizeSettings(settings)))
  } catch {
    // Storage may be unavailable: settings still apply for this session.
  }
}
