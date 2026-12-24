import { isApiError } from "@/lib/api/client"
import { apiRequest, applyTokens } from "@/lib/api/client"
import { clearSession, getRefreshToken } from "@/lib/api/session"
import type { AuthResponse, CurrentUser } from "@/lib/api/types"

export type LoginPayload = {
  email: string
  password: string
}

export type RegisterPayload = {
  email: string
  userName: string
  password: string
}

export async function login(payload: LoginPayload): Promise<AuthResponse> {
  const tokens = await apiRequest<AuthResponse>("/auth/login", {
    method: "POST",
    body: payload,
    // A 401 here means "wrong credentials", not "expired session".
    skipRefresh: true,
  })

  applyTokens(tokens)

  return tokens
}

export async function register(
  payload: RegisterPayload
): Promise<AuthResponse> {
  const tokens = await apiRequest<AuthResponse>("/auth/register", {
    method: "POST",
    body: payload,
    skipRefresh: true,
  })

  applyTokens(tokens)

  return tokens
}

export function me(): Promise<CurrentUser> {
  return apiRequest<CurrentUser>("/auth/me")
}

/**
 * Called once on boot. Without an access token in memory the `/me` request
 * takes the 401 path, rotates the stored refresh token and retries.
 */
export async function restoreSession(): Promise<CurrentUser | null> {
  try {
    return await me()
  } catch (error) {
    if (isApiError(error) && error.status === 401) {
      clearSession()
    }

    return null
  }
}

export async function logout(): Promise<void> {
  const refreshToken = getRefreshToken()

  clearSession()

  if (!refreshToken) {
    return
  }

  try {
    await apiRequest("/auth/logout", {
      method: "POST",
      body: { refreshToken },
      skipRefresh: true,
    })
  } catch {
    // The local session is already gone; a failed revoke must not block sign-out.
  }
}
