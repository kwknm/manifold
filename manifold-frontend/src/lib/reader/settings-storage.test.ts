import { beforeEach, describe, expect, it } from "vitest"

import {
  DEFAULT_READER_SETTINGS,
  loadSettings,
  saveSettings,
} from "@/lib/reader/settings-storage"

const KEY = "manifold:reader:settings:v1"

describe("settings-storage", () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it("returns defaults for missing or corrupt data", () => {
    expect(loadSettings()).toEqual(DEFAULT_READER_SETTINGS)
    localStorage.setItem(KEY, "{broken")
    expect(loadSettings()).toEqual(DEFAULT_READER_SETTINGS)
  })

  it("merges partial stored settings with defaults and clamps ranges", () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({ theme: "sepia", fontSize: 999, lineHeight: 0.1 })
    )
    const settings = loadSettings()
    expect(settings.theme).toBe("sepia")
    expect(settings.fontFamily).toBe("georgia")
    expect(settings.fontSize).toBe(28)
    expect(settings.lineHeight).toBe(1.2)
    expect(settings.maxWidth).toBe(720)
  })

  it("saves normalized settings", () => {
    saveSettings({ ...DEFAULT_READER_SETTINGS, theme: "dark", maxWidth: 2000 })
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? "{}")
    expect(parsed.theme).toBe("dark")
    expect(parsed.maxWidth).toBe(1000)
  })
})
