import { z } from "zod"

export const reviewSchema = z.object({
  rating: z
    .number()
    .refine(
      (rating) => rating >= 0.5 && rating <= 5 && (rating * 2) % 1 === 0,
      "Rating must be between 0.5 and 5 in steps of 0.5."
    ),
  content: z
    .string()
    .max(4000, "Review is limited to 4000 characters.")
    .refine(
      (content) => content.trim().length > 0,
      "Review text is required."
    ),
  quoteNoteIds: z.array(z.string()),
})

export type ReviewFormValues = z.infer<typeof reviewSchema>
