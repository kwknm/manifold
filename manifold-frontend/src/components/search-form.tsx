"use client"

import * as React from "react"
import { useNavigate, useSearchParams } from "react-router-dom"
import { RiSearchLine } from "@remixicon/react"

import { Label } from "@/components/ui/label"
import { SidebarInput } from "@/components/ui/sidebar"
import { toSearchParams } from "@/lib/query-schemas"

export function SearchForm({ ...props }: React.ComponentProps<"form">) {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const urlSearch = searchParams.get("search") ?? ""

  const [value, setValue] = React.useState(urlSearch)
  const [syncedSearch, setSyncedSearch] = React.useState(urlSearch)

  // Keeps the header field in step with the URL (back button, filter chips).
  if (urlSearch !== syncedSearch) {
    setSyncedSearch(urlSearch)
    setValue(urlSearch)
  }

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    const params = toSearchParams({ search: value.trim() })

    navigate(params.size > 0 ? `/?${params.toString()}` : "/")
  }

  return (
    <form onSubmit={handleSubmit} {...props}>
      <div className="relative">
        <Label className="sr-only" htmlFor="search">
          Search in the library
        </Label>
        <SidebarInput
          className="h-8 pl-7"
          id="search"
          placeholder="Search in the library..."
          type="search"
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
        <RiSearchLine className="pointer-events-none absolute top-1/2 left-2 size-4 -translate-y-1/2 opacity-50 select-none" />
      </div>
    </form>
  )
}
