import type * as React from "react"
import { Navigate, Outlet, useLocation } from "react-router-dom"
import { RiLoaderLine } from "@remixicon/react"

import { useAuth } from "@/components/auth-provider"

/**
 * Guards the routes below it. Without `fallback` a guest is sent to the login
 * page (remembering where they were headed); with `fallback` the caller decides
 * what a guest sees instead — the landing page on `/`.
 */
export function RequireAuth({ fallback }: { fallback?: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth()
  const location = useLocation()

  // Restoring the session hits `/me`, so a redirect before it settles would
  // bounce a signed-in reader to the login page on every reload.
  if (isLoading) {
    return (
      <div className="flex min-h-svh items-center justify-center bg-background">
        <RiLoaderLine className="size-5 animate-spin text-muted-foreground" />
        <span className="sr-only">Restoring your session</span>
      </div>
    )
  }

  if (!isAuthenticated) {
    return (
      fallback ?? (
        <Navigate to="/login" state={{ from: location.pathname }} replace />
      )
    )
  }

  return <Outlet />
}
