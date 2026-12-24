import { useRouteError } from "react-router-dom"

import { ReaderError } from "@/components/reader/reader-error"
import { READER_MESSAGES } from "@/lib/reader/messages"

export function ReaderRouteErrorPage() {
  const error = useRouteError()
  const message =
    error instanceof Error && error.message
      ? error.message
      : "The reader failed to load."

  return (
    <div className="flex min-h-svh items-center justify-center bg-background text-foreground">
      <ReaderError
        message={message}
        onBack={() => {
          window.location.assign("/")
        }}
        title={READER_MESSAGES.retry}
      />
    </div>
  )
}
