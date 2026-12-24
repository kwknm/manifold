import { Link } from "react-router-dom"
import { RiAddLine } from "@remixicon/react"

import { Button } from "@/components/ui/button"

export function NotFoundPage() {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-4 p-6 text-center">
      <p className="font-heading text-5xl tracking-tight">404</p>
      <h1 className="font-heading text-2xl">This page does not exist</h1>
      <p className="max-w-sm text-sm text-muted-foreground">
        The link may be outdated, or the book was deleted. Your library is one
        click away.
      </p>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button render={<Link to="/" />}>Back to the library</Button>
        <Button render={<Link to="/books/new" />} variant="outline">
          <RiAddLine />
          Upload a book
        </Button>
      </div>
    </div>
  )
}
