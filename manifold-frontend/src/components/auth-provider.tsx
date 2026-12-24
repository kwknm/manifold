/* eslint-disable react-refresh/only-export-components */
import * as React from "react"

import {
  login as loginRequest,
  logout as logoutRequest,
  register as registerRequest,
  restoreSession,
  type LoginPayload,
  type RegisterPayload,
} from "@/lib/api/auth"
import type { CurrentUser } from "@/lib/api/types"
import { getRefreshToken, subscribeSession } from "@/lib/api/session"
import { queryClient } from "@/lib/query-client"

type AuthProviderState = {
  user: CurrentUser | null
  isAuthenticated: boolean
  /** True until the stored session has been resolved on boot. */
  isLoading: boolean
  login: (payload: LoginPayload) => Promise<void>
  register: (payload: RegisterPayload) => Promise<void>
  logout: () => Promise<void>
}

type AuthProviderProps = {
  children: React.ReactNode
}

const AuthProviderContext = React.createContext<AuthProviderState | undefined>(
  undefined
)

export function AuthProvider({ children }: AuthProviderProps) {
  const [user, setUser] = React.useState<CurrentUser | null>(null)
  const [isLoading, setIsLoading] = React.useState(true)

  React.useEffect(() => {
    let active = true

    restoreSession()
      .then((restored) => {
        if (active) {
          setUser(restored)
        }
      })
      .finally(() => {
        if (active) {
          setIsLoading(false)
        }
      })

    return () => {
      active = false
    }
  }, [])

  React.useEffect(
    () =>
      subscribeSession(() => {
        if (getRefreshToken() === null) {
          queryClient.clear()
          setUser(null)
        }
      }),
    []
  )

  const login = React.useCallback(async (payload: LoginPayload) => {
    await loginRequest(payload)
    // Another account must not inherit the previous one's cached catalog.
    queryClient.clear()
    setUser(await restoreSession())
  }, [])

  const register = React.useCallback(async (payload: RegisterPayload) => {
    await registerRequest(payload)
    queryClient.clear()
    setUser(await restoreSession())
  }, [])

  const logout = React.useCallback(async () => {
    await logoutRequest()
    // Another account must not inherit the previous one's cached catalog.
    queryClient.clear()
    setUser(null)
  }, [])

  const value = React.useMemo(
    () => ({
      user,
      isAuthenticated: user !== null,
      isLoading,
      login,
      register,
      logout,
    }),
    [user, isLoading, login, register, logout]
  )

  return (
    <AuthProviderContext.Provider value={value}>
      {children}
    </AuthProviderContext.Provider>
  )
}

export function useAuth() {
  const context = React.useContext(AuthProviderContext)

  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider")
  }

  return context
}
