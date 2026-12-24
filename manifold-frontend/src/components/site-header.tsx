import { Link, useLocation } from "react-router-dom"
import { RiLayoutLeftLine } from "@remixicon/react"

import { SearchForm } from "@/components/search-form"
import { useAuth } from "@/components/auth-provider"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
import { Button } from "@/components/ui/button"
import { Separator } from "@/components/ui/separator"
import { useSidebar } from "@/components/ui/sidebar"

type Crumb = {
  label: string
  to: string
}

/** Derived from the path, so every page gets a trail without extra wiring. */
function useCrumbs(): Crumb[] {
  const { pathname } = useLocation()
  const segments = pathname.split("/").filter((segment) => segment.length > 0)
  const crumbs: Crumb[] = [{ label: "My Library", to: "/" }]

  if (segments[0] === "books" && segments[1] === "new") {
    crumbs.push({ label: "Upload", to: "/books/new" })
  } else if (segments[0] === "books" && segments.length > 1) {
    crumbs.push({ label: "Book", to: pathname })
  } else if (segments[0] === "tags") {
    crumbs.push({ label: "Tags", to: "/tags" })
  } else if (segments[0] === "settings") {
    crumbs.push({ label: "Settings", to: "/settings" })
  }

  return crumbs
}

export function SiteHeader() {
  const { toggleSidebar } = useSidebar()
  const { user } = useAuth()
  const crumbs = useCrumbs()
  const isLibraryRoot = crumbs.length === 1

  return (
    <header className="sticky top-0 z-50 flex w-full items-center border-b bg-background">
      <div className="flex h-(--header-height) w-full items-center gap-2 px-4">
        <Button
          className="h-8 w-8"
          size="icon"
          variant="ghost"
          onClick={toggleSidebar}
        >
          <RiLayoutLeftLine />
          <span className="sr-only">Toggle navigation</span>
        </Button>

        <Separator
          className="mr-2 data-vertical:h-4 data-vertical:self-auto"
          orientation="vertical"
        />

        <Breadcrumb className="hidden sm:block">
          <BreadcrumbList>
            {crumbs.map((crumb, index) => {
              const isLast = index === crumbs.length - 1

              return (
                <BreadcrumbItem key={crumb.to}>
                  {index > 0 ? <BreadcrumbSeparator /> : null}
                  {isLast ? (
                    <BreadcrumbPage>{crumb.label}</BreadcrumbPage>
                  ) : (
                    <BreadcrumbLink render={<Link to={crumb.to} />}>
                      {crumb.label}
                    </BreadcrumbLink>
                  )}
                </BreadcrumbItem>
              )
            })}
          </BreadcrumbList>
        </Breadcrumb>

        {isLibraryRoot ? (
          <span className="hidden text-sm text-muted-foreground sm:inline">
            {user?.userName ? `Signed in as ${user.userName}` : ""}
          </span>
        ) : null}

        <SearchForm className="ml-auto w-full sm:w-64" />
      </div>
    </header>
  )
}
