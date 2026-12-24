import * as React from "react"
import { Link, useNavigate } from "react-router-dom"
import { zodResolver } from "@hookform/resolvers/zod"
import { Controller, useForm } from "react-hook-form"
import type { z } from "zod"
import { toast } from "sonner"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Progress,
  ProgressLabel,
  ProgressValue,
} from "@/components/ui/progress"
import { useTags, useUploadBook } from "@/hooks/use-library"
import { isApiError } from "@/lib/api/client"
import { formatFileSize } from "@/lib/book-format"
import { ACCEPT_ATTRIBUTE, uploadBookSchema } from "@/lib/book-schemas"

type UploadFormValues = z.input<typeof uploadBookSchema>
type UploadResult = z.output<typeof uploadBookSchema>

/** Server field names are PascalCase; the form uses camelCase. */
const SERVER_FIELD_MAP: Record<string, "file" | "tagIds" | undefined> = {
  file: "file",
  tagids: "tagIds",
}

export function BookUploadPage() {
  const navigate = useNavigate()
  const tags = useTags()
  const upload = useUploadBook()

  const [progress, setProgress] = React.useState(0)
  const [formError, setFormError] = React.useState<string | null>(null)

  // The file control starts as null; the schema narrows it to a File on submit,
  // so the third type argument is the schema output.
  const form = useForm<UploadFormValues, unknown, UploadResult>({
    resolver: zodResolver(uploadBookSchema),
    defaultValues: { file: null, tagIds: [] },
    mode: "onTouched",
  })

  async function onSubmit(values: UploadResult) {
    setFormError(null)
    setProgress(0)

    try {
      const book = await upload.mutateAsync({
        file: values.file,
        tagIds: values.tagIds,
        options: { onProgress: setProgress },
      })

      toast.success(`Added “${book.title}”.`)
      navigate(`/books/${book.id}`, { replace: true })
    } catch (error) {
      if (isApiError(error)) {
        for (const [field, message] of Object.entries(error.fieldErrors())) {
          const target = SERVER_FIELD_MAP[field]
          if (target) {
            form.setError(target, { message })
          }
        }

        setFormError(error.message)
        return
      }

      setFormError("The upload failed. Please try again.")
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 p-4 sm:p-6">
      <div>
        <h1 className="font-heading text-3xl tracking-tight">Upload a book</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Title, authors, ISBN, page count and the cover are read from the file
          itself — there is nothing else to fill in.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Book file</CardTitle>
          <CardDescription>EPUB, FB2, FB2.ZIP or PDF, up to 100 MiB.</CardDescription>
        </CardHeader>
        <CardContent>
          <form
            className="flex flex-col gap-5"
            noValidate
            onSubmit={form.handleSubmit(onSubmit)}
          >
            <FieldGroup>
              <Controller
                name="file"
                control={form.control}
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel htmlFor="book-file">File</FieldLabel>
                    <Input
                      accept={ACCEPT_ATTRIBUTE}
                      aria-invalid={fieldState.invalid}
                      id="book-file"
                      type="file"
                      onBlur={field.onBlur}
                      onChange={(event) =>
                        field.onChange(event.target.files?.[0] ?? null)
                      }
                    />
                    <FieldDescription>
                      One file per upload. The file is stored as-is and parsed
                      for metadata.
                    </FieldDescription>
                    {field.value ? (
                      <p className="text-sm text-muted-foreground">
                        {field.value.name} · {formatFileSize(field.value.size)}
                      </p>
                    ) : null}
                    {fieldState.invalid && (
                      <FieldError errors={[fieldState.error]} />
                    )}
                  </Field>
                )}
              />

              <Controller
                name="tagIds"
                control={form.control}
                render={({ field, fieldState }) => (
                  <FieldSet>
                    <FieldLegend variant="label">Tags</FieldLegend>
                    <FieldDescription>
                      Optional. Tags can also be attached later.
                    </FieldDescription>
                    {tags.isSuccess && tags.data.length > 0 ? (
                      <FieldGroup data-slot="checkbox-group">
                        {tags.data.map((tag) => (
                          <Field key={tag.id} orientation="horizontal">
                            <Checkbox
                              checked={field.value.includes(tag.id)}
                              id={`upload-tag-${tag.id}`}
                              onCheckedChange={(checked) => {
                                field.onChange(
                                  checked === true
                                    ? [...field.value, tag.id]
                                    : field.value.filter((id) => id !== tag.id)
                                )
                                field.onBlur()
                              }}
                            />
                            <FieldLabel
                              className="font-normal"
                              htmlFor={`upload-tag-${tag.id}`}
                            >
                              <span
                                aria-hidden
                                className="size-2 rounded-full"
                                style={{ backgroundColor: tag.colorHex }}
                              />
                              {tag.name}
                            </FieldLabel>
                          </Field>
                        ))}
                      </FieldGroup>
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        No tags yet.{" "}
                        <Link
                          className="underline underline-offset-4"
                          to="/tags"
                        >
                          Create one first
                        </Link>
                        .
                      </p>
                    )}
                    {fieldState.invalid && (
                      <FieldError errors={[fieldState.error]} />
                    )}
                  </FieldSet>
                )}
              />
            </FieldGroup>

            {upload.isPending ? (
              <Progress className="w-full" value={progress}>
                <ProgressLabel>Uploading</ProgressLabel>
                <ProgressValue />
              </Progress>
            ) : null}

            {formError !== null ? (
              <Alert variant="destructive">
                <AlertTitle>Upload failed</AlertTitle>
                <AlertDescription>{formError}</AlertDescription>
              </Alert>
            ) : null}

            <div className="flex items-center gap-2">
              <Button disabled={upload.isPending} size="lg" type="submit">
                {upload.isPending ? "Uploading…" : "Upload book"}
              </Button>
              <Button render={<Link to="/" />} type="button" variant="ghost">
                Cancel
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
