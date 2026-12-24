import { RiArrowLeftLine } from "@remixicon/react"

import { Button } from "@/components/ui/button"
import { READER_MESSAGES } from "@/lib/reader/messages"

export function ReaderLoading({
  label,
  detail,
}: {
  label?: string
  detail?: string
}) {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-3 p-6 text-center">
      <div className="size-8 animate-spin rounded-full border-2 border-current border-t-transparent" />
      {label ? <p className="text-sm">{label}</p> : null}
      {detail ? (
        <p className="text-xs opacity-70" aria-live="polite">
          {detail}
        </p>
      ) : null}
    </div>
  )
}

export function ReaderError({
  title,
  message,
  onBack,
  onRetry,
}: {
  title: string
  message?: string
  onBack: () => void
  onRetry?: () => void
}) {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-xl font-medium">{title}</h1>
      {message ? <p className="max-w-md text-sm opacity-75">{message}</p> : null}
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button onClick={onBack} variant="outline">
          <RiArrowLeftLine />
          {READER_MESSAGES.backToBook}
        </Button>
        {onRetry ? <Button onClick={onRetry}>{READER_MESSAGES.retry}</Button> : null}
      </div>
    </div>
  )
}

export function ReaderLargeFile({
  sizeBytes,
  onOpen,
  onBack,
}: {
  sizeBytes: number
  onOpen: () => void
  onBack: () => void
}) {
  const megabytes = Math.ceil(sizeBytes / (1024 * 1024))

  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-xl font-medium">
        {READER_MESSAGES.largeFileTitle}
      </h1>
      <p className="max-w-md text-sm opacity-75">
        {READER_MESSAGES.largeFileBodyPrefix} ({megabytes} MB)
      </p>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button onClick={onOpen}>{READER_MESSAGES.openLargeFile}</Button>
        <Button onClick={onBack} variant="outline">
          <RiArrowLeftLine />
          {READER_MESSAGES.backToBook}
        </Button>
      </div>
    </div>
  )
}

export function ReaderUnsupported({ onBack }: { onBack: () => void }) {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-xl font-medium">
        {READER_MESSAGES.unsupportedFormat}
      </h1>
      <Button onClick={onBack} variant="outline">
        <RiArrowLeftLine />
        {READER_MESSAGES.backToBook}
      </Button>
    </div>
  )
}
