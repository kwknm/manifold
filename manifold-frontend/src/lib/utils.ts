import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function getContrastTextColor(hexColor: string): "#ffffff" | "#18181b" {
  const match = /^#?([0-9a-f]{6})$/i.exec(hexColor.trim())

  if (!match) {
    return "#ffffff"
  }

  const value = Number.parseInt(match[1], 16)
  const red = (value >> 16) & 255
  const green = (value >> 8) & 255
  const blue = value & 255
  const luminance = (0.299 * red + 0.587 * green + 0.114 * blue) / 255

  return luminance > 0.65 ? "#18181b" : "#ffffff"
}
