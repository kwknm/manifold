import { z } from "zod"

/** Tag name 1…100 and a strict `#RRGGBB` colour (MVP-CONTRACT.md D-16). */
export const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/

export const tagSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Name is required.")
    .max(100, "Name is limited to 100 characters."),
  colorHex: z
    .string()
    .trim()
    .regex(
      HEX_COLOR_PATTERN,
      "Use a six-digit hex colour, for example #C2410C."
    ),
})

export type TagValues = z.infer<typeof tagSchema>
