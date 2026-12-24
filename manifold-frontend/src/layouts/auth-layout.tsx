import { Outlet } from "react-router-dom"
import { RiCommandLine } from "@remixicon/react"

export function AuthLayout() {
  return (
    <div className="auth-backdrop flex min-h-svh flex-col items-center justify-center gap-6 p-6">
      <div className="flex flex-col items-center gap-2">
        <div className="flex size-10 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-lg shadow-primary/25">
          <RiCommandLine className="size-5" />
        </div>
        <div className="text-center">
          <p className="font-heading text-lg leading-tight font-medium">
            Manifold
          </p>
          <p className="text-sm text-muted-foreground">
            Personal Digital Library
          </p>
        </div>
      </div>

      <Outlet />
    </div>
  )
}
