import { zodResolver } from "@hookform/resolvers/zod"
import { Controller, useForm } from "react-hook-form"

import { Button } from "@/components/ui/button"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { isApiError } from "@/lib/api/client"
import { tagSchema, type TagValues } from "@/lib/tag-schemas"

const FALLBACK_COLOR = "#C2410C"
const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/

export function TagForm({
  defaultValues,
  submitLabel,
  isSubmitting,
  onSubmit,
  onCancel,
}: {
  defaultValues: TagValues
  submitLabel: string
  isSubmitting: boolean
  onSubmit: (values: TagValues) => Promise<void>
  onCancel?: () => void
}) {
  const form = useForm<TagValues>({
    resolver: zodResolver(tagSchema),
    defaultValues,
    mode: "onTouched",
  })

  const rootError = form.formState.errors.root?.message

  async function handleSubmit(values: TagValues) {
    try {
      await onSubmit(values)
    } catch (error) {
      if (isApiError(error)) {
        const fields = error.fieldErrors()

        if (fields.name) {
          form.setError("name", { message: fields.name })
        } else if (fields.colorhex) {
          form.setError("colorHex", { message: fields.colorhex })
        } else {
          form.setError("root", { message: error.message })
        }

        return
      }

      form.setError("root", { message: "Could not save the tag." })
    }
  }

  return (
    <form
      className="flex flex-col gap-4"
      id={`tag-form-${defaultValues.name || "new"}`}
      noValidate
      onSubmit={form.handleSubmit(handleSubmit)}
    >
      <FieldGroup>
        <Controller
          name="name"
          control={form.control}
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor="tag-name">Name</FieldLabel>
              <Input
                {...field}
                id="tag-name"
                aria-invalid={fieldState.invalid}
                autoComplete="off"
                placeholder="Science fiction"
              />
              {fieldState.invalid && <FieldError errors={[fieldState.error]} />}
            </Field>
          )}
        />

        <Controller
          name="colorHex"
          control={form.control}
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor="tag-color">Colour</FieldLabel>
              <div className="flex items-center gap-2">
                <input
                  aria-label="Pick a colour"
                  className="size-8 shrink-0 rounded-md border border-input bg-transparent"
                  id="tag-color"
                  type="color"
                  value={
                    HEX_COLOR_PATTERN.test(field.value)
                      ? field.value
                      : FALLBACK_COLOR
                  }
                  onChange={(event) =>
                    field.onChange(event.target.value.toUpperCase())
                  }
                />
                <Input
                  className="w-32 font-mono"
                  aria-invalid={fieldState.invalid}
                  value={field.value}
                  onChange={(event) => field.onChange(event.target.value)}
                />
              </div>
              <FieldDescription>
                Six digits, for example #C2410C.
              </FieldDescription>
              {fieldState.invalid && <FieldError errors={[fieldState.error]} />}
            </Field>
          )}
        />
      </FieldGroup>

      {rootError !== undefined && (
        <p className="text-sm text-destructive" role="alert">
          {rootError}
        </p>
      )}

      <div className="flex items-center gap-2">
        <Button disabled={isSubmitting} type="submit">
          {isSubmitting ? "Saving…" : submitLabel}
        </Button>
        {onCancel ? (
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  )
}
