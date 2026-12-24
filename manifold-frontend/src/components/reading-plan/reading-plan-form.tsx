import * as React from "react"
import { toast } from "sonner"

import { ReadingPlanPreviewResult } from "@/components/reading-plan/reading-plan-preview"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  usePreviewReadingPlan,
  useReadingVolume,
  useSaveReadingPlan,
} from "@/hooks/use-reading-plan"
import { isApiError } from "@/lib/api/client"
import type {
  ReadingPlan,
  ReadingPlanConstraints,
  ReadingPlanPreview,
} from "@/lib/api/types"
import {
  browserTimeZone,
  formatWordCount,
  localDateInTimeZone,
  WEEKDAY_LABELS,
} from "@/lib/reading-plan-format"

type OverrideDraft = {
  date: string
  minutes: number
}

const WPM_PRESETS = [100, 150, 200, 250, 300]

function errorMessage(error: unknown): string {
  if (isApiError(error)) {
    const fieldMessages = Object.values(error.fieldErrors()).flat()
    if (fieldMessages.length > 0) {
      return fieldMessages.join(" ")
    }
    return error.message
  }
  return error instanceof Error ? error.message : "Request failed."
}

export function ReadingPlanForm({
  bookId,
  initial,
  onSaved,
  onCancel,
}: {
  bookId: string
  initial?: ReadingPlan
  onSaved?: (plan: ReadingPlan) => void
  onCancel?: () => void
}) {
  const defaultTimeZone = initial?.timeZone ?? browserTimeZone()
  const [timeZone] = React.useState(defaultTimeZone)
  const [startDate, setStartDate] = React.useState(
    initial?.startDate ?? localDateInTimeZone(defaultTimeZone)
  )
  const [deadline, setDeadline] = React.useState(initial?.deadline ?? "")
  const [minutes, setMinutes] = React.useState<number[]>(
    initial?.minutesByWeekday ?? [30, 30, 30, 30, 30, 60, 60]
  )
  const [overrides, setOverrides] = React.useState<OverrideDraft[]>(
    initial?.dateOverrides ?? []
  )
  const [wordsPerMinute, setWordsPerMinute] = React.useState(
    initial?.wordsPerMinute ?? 200
  )
  const [preview, setPreview] = React.useState<ReadingPlanPreview | null>(null)
  const [formError, setFormError] = React.useState<string | null>(null)

  const volume = useReadingVolume(bookId)
  const previewMutation = usePreviewReadingPlan(bookId)
  const saveMutation = useSaveReadingPlan(bookId)

  const volumeData = volume.data
  const volumeReady =
    volumeData?.state === "ready" &&
    Boolean(volumeData.wordCount && volumeData.wordCount > 0)
  const volumeBusy =
    volume.isPending ||
    volumeData?.state === "pending" ||
    volumeData?.state === "running"

  const invalidatePreview = () => {
    setPreview(null)
    setFormError(null)
  }

  const buildConstraints = (): ReadingPlanConstraints => ({
    startDate,
    timeZone,
    deadline: deadline.trim() === "" ? null : deadline,
    minutesByWeekday: minutes,
    dateOverrides: overrides
      .filter((item) => item.date.trim() !== "")
      .map((item) => ({ date: item.date, minutes: item.minutes })),
    wordsPerMinute,
  })

  const handlePreview = async () => {
    setFormError(null)
    setPreview(null)

    try {
      const result = await previewMutation.mutateAsync(buildConstraints())
      setPreview(result)
    } catch (error) {
      if (
        isApiError(error) &&
        (error.problem?.code === "BookVolumePending" ||
          error.problem?.code === "BookVolumeFailed")
      ) {
        void volume.refetch()
      }
      setFormError(errorMessage(error))
    }
  }

  const handleSave = async () => {
    if (!preview?.feasible) {
      return
    }

    setFormError(null)

    try {
      const saved = await saveMutation.mutateAsync(buildConstraints())
      toast.success("Reading plan saved.")
      onSaved?.(saved)
    } catch (error) {
      setFormError(errorMessage(error))
    }
  }

  const updateMinutes = (index: number, value: string) => {
    const parsed = value === "" ? 0 : Number(value)
    if (!Number.isFinite(parsed)) {
      return
    }
    setMinutes((current) =>
      current.map((item, itemIndex) =>
        itemIndex === index ? Math.trunc(parsed) : item
      )
    )
    invalidatePreview()
  }

  const updateOverride = (
    index: number,
    patch: Partial<OverrideDraft>
  ) => {
    setOverrides((current) =>
      current.map((item, itemIndex) =>
        itemIndex === index ? { ...item, ...patch } : item
      )
    )
    invalidatePreview()
  }

  const addOverride = () => {
    setOverrides((current) => [...current, { date: startDate, minutes: 0 }])
    invalidatePreview()
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="rounded-md border p-3 text-sm" role="status">
        {volumeBusy ? (
          <span>Determining book volume…</span>
        ) : volume.isError ? (
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-destructive">
              Could not load book volume: {errorMessage(volume.error)}
            </span>
            <Button
              onClick={() => void volume.refetch()}
              size="sm"
              type="button"
              variant="outline"
            >
              Try again
            </Button>
          </div>
        ) : volumeData?.state === "failed" ? (
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-destructive">
              Could not determine book volume. Retrying in{" "}
              {Math.max(1, volumeData.retryAfterSeconds ?? 2)}s.
            </span>
            <Button
              onClick={() => void volume.refetch()}
              size="sm"
              type="button"
              variant="outline"
            >
              Try again
            </Button>
          </div>
        ) : volumeData?.state === "ready" &&
          (!volumeData.wordCount || volumeData.wordCount <= 0) ? (
          <span className="text-destructive">
            Book volume could not be determined, so a plan cannot be built.
          </span>
        ) : volumeReady ? (
          <span>
            Book volume:{" "}
            <strong>{formatWordCount(volumeData?.wordCount)}</strong> words
            {volumeData?.wordCountIsEstimated ? " (approximate)" : ""}
          </span>
        ) : (
          <span>Determining book volume…</span>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="plan-start-date">Start date</FieldLabel>
          <Input
            id="plan-start-date"
            onChange={(event) => {
              setStartDate(event.target.value)
              invalidatePreview()
            }}
            type="date"
            value={startDate}
          />
        </Field>

        <Field>
          <FieldLabel htmlFor="plan-deadline">Deadline (optional)</FieldLabel>
          <Input
            id="plan-deadline"
            onChange={(event) => {
              setDeadline(event.target.value)
              invalidatePreview()
            }}
            type="date"
            value={deadline}
          />
        </Field>
      </div>

      <Field>
        <FieldLabel>Minutes per weekday</FieldLabel>
        <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
          {WEEKDAY_LABELS.map((label, index) => (
            <label
              className="flex flex-col gap-1 text-xs text-muted-foreground"
              key={label}
            >
              {label}
              <Input
                aria-label={`${label} minutes`}
                max={720}
                min={0}
                onChange={(event) => updateMinutes(index, event.target.value)}
                type="number"
                value={minutes[index] ?? 0}
              />
            </label>
          ))}
        </div>
      </Field>

      <Field>
        <FieldLabel htmlFor="plan-wpm">Reading speed, words per minute</FieldLabel>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            className="w-28"
            id="plan-wpm"
            max={500}
            min={50}
            onChange={(event) => {
              const value = Number(event.target.value)
              setWordsPerMinute(Number.isFinite(value) ? value : 0)
              invalidatePreview()
            }}
            type="number"
            value={wordsPerMinute}
          />
          {WPM_PRESETS.map((preset) => (
            <Button
              key={preset}
              onClick={() => {
                setWordsPerMinute(preset)
                invalidatePreview()
              }}
              size="sm"
              type="button"
              variant={wordsPerMinute === preset ? "default" : "outline"}
            >
              {preset}
            </Button>
          ))}
        </div>
        <FieldDescription>Allowed range: 50–500 words per minute.</FieldDescription>
      </Field>

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-medium">Date exceptions</span>
          <Button onClick={addOverride} size="sm" type="button" variant="outline">
            Add date
          </Button>
        </div>
        {overrides.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Add a date with its own minutes, including 0 for holidays or days off.
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {overrides.map((item, index) => (
              <div className="flex flex-wrap items-end gap-2" key={index}>
                <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                  Date
                  <Input
                    onChange={(event) =>
                      updateOverride(index, { date: event.target.value })
                    }
                    type="date"
                    value={item.date}
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                  Minutes
                  <Input
                    className="w-24"
                    max={720}
                    min={0}
                    onChange={(event) =>
                      updateOverride(index, {
                        minutes: Math.max(
                          0,
                          Math.trunc(Number(event.target.value) || 0)
                        ),
                      })
                    }
                    type="number"
                    value={item.minutes}
                  />
                </label>
                <Button
                  onClick={() => {
                    setOverrides((current) =>
                      current.filter((_, itemIndex) => itemIndex !== index)
                    )
                    invalidatePreview()
                  }}
                  size="sm"
                  type="button"
                  variant="ghost"
                >
                  Remove
                </Button>
              </div>
            ))}
          </div>
        )}
      </div>

      <p className="text-xs text-muted-foreground">
        Plan time zone: {timeZone}. Dates and statuses use this zone.
      </p>

      {formError ? (
        <p className="text-sm text-destructive" role="alert">
          {formError}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          disabled={!volumeReady || previewMutation.isPending}
          onClick={() => void handlePreview()}
          type="button"
        >
          {previewMutation.isPending ? "Calculating…" : "Preview"}
        </Button>
        <Button
          disabled={!volumeReady || !preview?.feasible || saveMutation.isPending}
          onClick={() => void handleSave()}
          type="button"
          variant="outline"
        >
          {saveMutation.isPending ? "Saving…" : "Save plan"}
        </Button>
        {onCancel ? (
          <Button onClick={onCancel} type="button" variant="ghost">
            Cancel
          </Button>
        ) : null}
      </div>

      {preview ? (
        <ReadingPlanPreviewResult preview={preview} timeZone={timeZone} />
      ) : null}
    </div>
  )
}
