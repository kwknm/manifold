import {
  clearSession,
  getAccessToken,
  getRefreshToken,
  setAccessToken,
  setAccessTokenExpiresAt,
  setRefreshToken,
  withAuthLock,
} from "@/lib/api/session"
import type { AuthResponse } from "@/lib/api/types"

/** RFC 7807 body returned by the services (MVP-CONTRACT.md §7). */
export type ProblemDetails = {
  type?: string
  title?: string
  status?: number
  detail?: string
  errors?: Record<string, string[]>
  code?: string
  retryAfterSeconds?: number
  shortfallMinutes?: number
  suggestedExtraMinutesPerDay?: number | null
}

/**
 * The Aspire gateway listens on 3000 and serves `/api/auth/**` and
 * `/api/catalog/**`. Override with `VITE_API_BASE_URL` — set it to `/api` to go
 * through the dev-server proxy instead of calling the gateway cross-origin.
 */
const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL ?? "http://localhost:3000/api"
).replace(/\/$/, "")

export const UNREACHABLE_MESSAGE =
  "Cannot reach the server. Check that the backend is running."

export class ApiError extends Error {
  /** HTTP status, or 0 when the request never reached the server. */
  status: number
  problem: ProblemDetails | undefined

  constructor(status: number, message: string, problem?: ProblemDetails) {
    super(message)
    this.name = "ApiError"
    this.status = status
    this.problem = problem
  }

  /** First message per field, ready for `form.setError`. */
  fieldErrors(): Record<string, string> {
    const errors = this.problem?.errors

    if (!errors) {
      return {}
    }

    return Object.fromEntries(
      Object.entries(errors).map(([field, messages]) => [
        field.toLowerCase(),
        messages[0] ?? "Invalid value.",
      ])
    )
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError
}

function isProblemDetails(value: unknown): value is ProblemDetails {
  return typeof value === "object" && value !== null && "title" in value
}

function defaultMessage(status: number) {
  switch (status) {
    case 400:
      return "The request was rejected."
    case 401:
      return "Your session has expired. Sign in again."
    case 403:
      return "You do not have access to this resource."
    case 404:
      return "Nothing found at this address."
    case 409:
      return "That value is already taken."
    case 413:
      return "The file is too large."
    case 429:
      return "Too many attempts. Try again in a minute."
    case 502:
    case 503:
    case 504:
      return "A storage or metadata service is unavailable. Try again."
    default:
      return "Something went wrong on the server."
  }
}

async function toApiError(response: Response): Promise<ApiError> {
  let problem: ProblemDetails | undefined

  try {
    const body: unknown = await response.json()
    if (isProblemDetails(body)) {
      problem = body
    }
  } catch {
    // Empty body or HTML from a proxy: fall back to the status text.
  }

  return new ApiError(
    response.status,
    problem?.detail ?? problem?.title ?? defaultMessage(response.status),
    problem
  )
}

export function applyTokens(tokens: AuthResponse) {
  setAccessToken(tokens.accessToken)
  const expiresAtMs = Date.parse(tokens.accessTokenExpiresAt)
  setAccessTokenExpiresAt(Number.isFinite(expiresAtMs) ? expiresAtMs : null)
  setRefreshToken(tokens.refreshToken)
}

let refreshInFlight: Promise<boolean> | null = null

/**
 * Rotates the token pair once for every concurrent 401. Never called for the
 * auth endpoints themselves, so it cannot recurse. A Web Lock serializes the
 * rotation across tabs; the refresh token is re-read inside the lock because
 * another tab may have rotated it while this tab was waiting.
 */
export function refreshSession(): Promise<boolean> {
  refreshInFlight ??= (async () => {
    try {
      return await withAuthLock(async () => {
        const refreshToken = getRefreshToken()

        if (!refreshToken) {
          return false
        }

        let response: Response

        try {
          response = await fetch(`${API_BASE_URL}/auth/refresh`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ refreshToken }),
          })
        } catch {
          throw new ApiError(0, UNREACHABLE_MESSAGE)
        }

        if (response.ok) {
          applyTokens((await response.json()) as AuthResponse)
          return true
        }

        if (response.status === 400 || response.status === 401) {
          clearSession()
          return false
        }

        throw await toApiError(response)
      })
    } finally {
      refreshInFlight = null
    }
  })()

  return refreshInFlight
}

export type RequestOptions = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"
  body?: unknown
  signal?: AbortSignal
  /** Set on auth calls: a 401 there is an answer, not an expired session. */
  skipRefresh?: boolean
  keepalive?: boolean
}

async function send(path: string, options: RequestOptions) {
  const headers = new Headers()
  const token = getAccessToken()
  let body: BodyInit | undefined

  if (token) {
    headers.set("Authorization", `Bearer ${token}`)
  }

  if (options.body !== undefined) {
    headers.set("Content-Type", "application/json")
    body = JSON.stringify(options.body)
  }

  try {
    return await fetch(`${API_BASE_URL}${path}`, {
      method: options.method ?? (body === undefined ? "GET" : "POST"),
      headers,
      body,
      signal: options.signal,
      keepalive: options.keepalive,
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error
    }

    throw new ApiError(0, UNREACHABLE_MESSAGE)
  }
}

async function readBody<T>(response: Response): Promise<T> {
  if (response.status === 204) {
    return undefined as T
  }

  if (!response.ok) {
    throw await toApiError(response)
  }

  const text = await response.text()

  return (text.length > 0 ? JSON.parse(text) : undefined) as T
}

export async function apiRequest<T>(
  path: string,
  options: RequestOptions = {}
): Promise<T> {
  const response = await send(path, options)

  if (response.status === 401 && options.skipRefresh !== true) {
    if (await refreshSession()) {
      const retried = await send(path, { ...options, skipRefresh: true })
      return readBody<T>(retried)
    }
  }

  return readBody<T>(response)
}

export type UploadOptions = {
  onProgress?: (percent: number) => void
  signal?: AbortSignal
}

/**
 * `fetch` cannot report upload progress, and the upload endpoint is the one
 * place where a 100 MiB body makes progress worth showing.
 */
export async function apiUpload<T>(
  path: string,
  formData: FormData,
  options: UploadOptions = {}
): Promise<T> {
  const attempt = () =>
    new Promise<{ status: number; body: string }>((resolve, reject) => {
      const request = new XMLHttpRequest()
      request.open("POST", `${API_BASE_URL}${path}`)
      request.responseType = "text"

      const token = getAccessToken()
      if (token) {
        request.setRequestHeader("Authorization", `Bearer ${token}`)
      }

      request.upload.addEventListener("progress", (event) => {
        if (event.lengthComputable && options.onProgress) {
          options.onProgress(Math.round((event.loaded / event.total) * 100))
        }
      })

      const abort = () => request.abort()
      options.signal?.addEventListener("abort", abort)

      const cleanUp = () => options.signal?.removeEventListener("abort", abort)

      request.addEventListener("load", () => {
        cleanUp()
        resolve({ status: request.status, body: request.responseText })
      })
      request.addEventListener("error", () => {
        cleanUp()
        reject(new ApiError(0, UNREACHABLE_MESSAGE))
      })
      request.addEventListener("abort", () => {
        cleanUp()
        reject(new DOMException("Upload aborted", "AbortError"))
      })

      request.send(formData)
    })

  const parse = (status: number, body: string): T => {
    if (status >= 200 && status < 300) {
      return (body.length > 0 ? JSON.parse(body) : undefined) as T
    }

    let problem: ProblemDetails | undefined
    try {
      const parsed: unknown = JSON.parse(body)
      if (isProblemDetails(parsed)) {
        problem = parsed
      }
    } catch {
      // Non-JSON error body: the status alone drives the message.
    }

    throw new ApiError(
      status,
      problem?.detail ?? problem?.title ?? defaultMessage(status),
      problem
    )
  }

  let result = await attempt()

  if (result.status === 401 && (await refreshSession())) {
    result = await attempt()
  }

  return parse(result.status, result.body)
}
