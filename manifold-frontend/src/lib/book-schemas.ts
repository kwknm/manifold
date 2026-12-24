import { z } from "zod"

/** Mirrors MVP-CONTRACT.md §6.3: EPUB / FB2 / PDF, up to 100 MiB. */
export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024
export const ACCEPTED_EXTENSIONS = [".epub", ".fb2.zip", ".fb2", ".pdf"] as const

export const ACCEPT_ATTRIBUTE = ACCEPTED_EXTENSIONS.join(",")

function hasAcceptedExtension(fileName: string) {
  const lower = fileName.toLowerCase()

  return ACCEPTED_EXTENSIONS.some((extension) => lower.endsWith(extension))
}

/**
 * The file control starts empty, so the schema accepts `null` and reports it as
 * "choose a file" — that keeps `useForm` default values honest without casts.
 */
export const uploadBookSchema = z.object({
  file: z
    .custom<File | null>((value) => value === null || value instanceof File, {
      error: "Choose a book file.",
    })
    .refine((file) => file !== null, { error: "Choose a book file." })
    .refine((file) => file === null || file.size > 0, {
      error: "That file is empty.",
    })
    .refine((file) => file === null || file.size <= MAX_UPLOAD_BYTES, {
      error: "The file is larger than 100 MiB.",
    })
    .refine((file) => file === null || hasAcceptedExtension(file.name), {
      error: "Supported formats: EPUB, FB2, FB2.ZIP, PDF.",
    }),
  tagIds: z.array(z.string()),
})

/** The upload endpoint takes only the file and tags (D-01: no metadata overrides). */
export type UploadBookValues = z.infer<typeof uploadBookSchema>

/**
 * Authors arrive as one comma-separated field. The checks run on the raw string
 * so every issue lands on the field itself: an issue at path `["authors", 0]`
 * would be invisible to React Hook Form's `fieldState.error`. The schema keeps
 * the raw string as its value — React Hook Form receives the schema output, so
 * transforms here would desync the resolver from the form.
 */
const authorList = z.string().superRefine((value, context) => {
  const names = splitAuthors(value)

  if (names.some((name) => name.length > 64)) {
    context.addIssue({
      code: "custom",
      message: "An author name is limited to 64 characters.",
    })
  }

  if (names.length > 20) {
    context.addIssue({
      code: "custom",
      message: "A book can have up to 20 authors.",
    })
  }
})

/** Splits and de-duplicates the comma-separated author field. */
export function splitAuthors(value: string) {
  return [
    ...new Set(
      value
        .split(",")
        .map((part) => part.trim())
        .filter((part) => part.length > 0)
    ),
  ]
}

export const updateBookSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Title is required.")
    .max(200, "Title is limited to 200 characters."),
  authors: authorList,
  isbn: z.string().trim().max(20, "An ISBN is limited to 20 characters."),
  tagIds: z.array(z.string()),
})

/** `authors` and `tagIds` accept `[]` to clear the collection (§6.6). */
export type UpdateBookValues = z.infer<typeof updateBookSchema>
