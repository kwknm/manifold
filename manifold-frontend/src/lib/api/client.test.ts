import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  getReadingProgress,
  putReadingProgress,
} from "@/lib/api/books"
import {
  ApiError,
  apiRequest,
  applyTokens,
  refreshSession,
} from "@/lib/api/client"
import { restoreSession } from "@/lib/api/auth"
import {
  clearSession,
  getAccessToken,
  getAccessTokenExpiresAtMs,
  getRefreshToken,
  setAccessToken,
  setRefreshToken,
  subscribeSession,
} from "@/lib/api/session"

const jsonResponse = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  })

const tokens = (access: string, refresh: string, expires = "2026-12-23T13:00:00Z") => ({
  accessToken: access,
  refreshToken: refresh,
  accessTokenExpiresAt: expires,
  refreshTokenExpiresAt: "2027-01-23T13:00:00Z",
})

describe("session and api client", () => {
  beforeEach(() => {
    localStorage.clear()
    clearSession()
    vi.unstubAllGlobals()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it.each([400, 401])(
    "refreshSession clears tokens on %s",
    async (status) => {
      setAccessToken("a1")
      setRefreshToken("r1")
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => jsonResponse(status, { title: "invalid" }))
      )

      await expect(refreshSession()).resolves.toBe(false)

      expect(getRefreshToken()).toBeNull()
      expect(getAccessToken()).toBeNull()
    }
  )

  it.each([429, 500])(
    "refreshSession keeps tokens and throws a temporary error on %s",
    async (status) => {
      setAccessToken("a1")
      setRefreshToken("r1")
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => jsonResponse(status, { title: "temporary" }))
      )

      await expect(refreshSession()).rejects.toMatchObject({ status })

      expect(getRefreshToken()).toBe("r1")
      expect(getAccessToken()).toBe("a1")
    }
  )

  it("refreshSession keeps tokens on network failure", async () => {
    setAccessToken("a1")
    setRefreshToken("r1")
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("network down")
      })
    )

    await expect(refreshSession()).rejects.toMatchObject({ status: 0 })
    expect(getRefreshToken()).toBe("r1")
  })

  it("deduplicates five concurrent 401s into one refresh call", async () => {
    setAccessToken("old")
    setRefreshToken("r1")
    let refreshCalls = 0
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)

      if (url.endsWith("/auth/refresh")) {
        refreshCalls += 1
        await Promise.resolve()
        return jsonResponse(200, tokens("new", "r2"))
      }

      const auth = new Headers(init?.headers).get("Authorization")
      if (auth === "Bearer old") {
        return jsonResponse(401, { title: "expired" })
      }
      return jsonResponse(200, { ok: true })
    })
    vi.stubGlobal("fetch", fetchMock)

    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        apiRequest<{ ok: boolean }>("/catalog/books/id/progress")
      )
    )

    expect(results.every((result) => result.ok)).toBe(true)
    expect(refreshCalls).toBe(1)
    expect(getAccessToken()).toBe("new")
    expect(getRefreshToken()).toBe("r2")
    expect(getAccessTokenExpiresAtMs()).toBe(
      Date.parse("2026-12-23T13:00:00Z")
    )
  })

  it("restoreSession keeps refresh token when the network is unavailable", async () => {
    setRefreshToken("r1")
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("offline")
      })
    )

    await expect(restoreSession()).resolves.toBeNull()
    expect(getRefreshToken()).toBe("r1")
  })

  it("serializes refresh across tabs with a shared Web Lock and fresh token", async () => {
    localStorage.setItem("manifold:refresh-token", "r1")
    let locked = false
    const waiters: Array<() => void> = []
    const lockMock = {
      request: async <T,>(
        _name: string,
        _options: unknown,
        callback: () => Promise<T>
      ): Promise<T> => {
        while (locked) {
          await new Promise<void>((resolve) => waiters.push(resolve))
        }
        locked = true
        try {
          return await callback()
        } finally {
          locked = false
          for (const resolve of waiters.splice(0)) {
            resolve()
          }
        }
      },
    }
    Object.defineProperty(navigator, "locks", {
      configurable: true,
      value: lockMock,
    })

    try {
      const bodies: Array<{ refreshToken: string }> = []
      const deferred: { release?: (response: Response) => void } = {}
      const fetchMock = vi.fn(
        async (_input: RequestInfo | URL, init?: RequestInit) => {
          const body = JSON.parse(String(init?.body)) as { refreshToken: string }
          bodies.push(body)
          if (bodies.length === 1) {
            return new Promise<Response>((resolve) => {
              deferred.release = resolve
            })
          }
          return jsonResponse(200, tokens("access-3", "r3"))
        }
      )
      vi.stubGlobal("fetch", fetchMock)

      vi.resetModules()
      const tabA = await import("@/lib/api/client")
      const promiseA = tabA.refreshSession()

      vi.resetModules()
      const tabB = await import("@/lib/api/client")
      const promiseB = tabB.refreshSession()

      await Promise.resolve()
      await Promise.resolve()
      expect(bodies).toHaveLength(1)

      deferred.release?.(jsonResponse(200, tokens("access-2", "r2")))
      await expect(promiseA).resolves.toBe(true)
      await expect(promiseB).resolves.toBe(true)

      expect(bodies).toEqual([{ refreshToken: "r1" }, { refreshToken: "r2" }])
      expect(localStorage.getItem("manifold:refresh-token")).toBe("r3")
    } finally {
      delete (navigator as unknown as { locks?: unknown }).locks
    }
  })

  it("storage removal notifies listeners and signs out; token rotation only clears access token", () => {
    const listener = vi.fn()
    const unsubscribe = subscribeSession(listener)
    setRefreshToken("r1")
    setAccessToken("a1")
    listener.mockClear()

    localStorage.setItem("manifold:refresh-token", "r2")
    window.dispatchEvent(
      new StorageEvent("storage", {
        key: "manifold:refresh-token",
        oldValue: "r1",
        newValue: "r2",
      })
    )
    expect(listener).not.toHaveBeenCalled()
    expect(getAccessToken()).toBeNull()
    expect(getRefreshToken()).toBe("r2")

    window.dispatchEvent(
      new StorageEvent("storage", {
        key: "manifold:refresh-token",
        oldValue: "r2",
        newValue: null,
      })
    )
    expect(listener).toHaveBeenCalledTimes(1)
    expect(getRefreshToken()).toBeNull()
    unsubscribe()
  })

  it("getReadingProgress returns null for 204 and putReadingProgress forwards keepalive", async () => {
    setAccessToken("tok")
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === "PUT") {
          return jsonResponse(200, {
            locationType: "epub",
            locationVersion: 1,
            location: "{}",
            percent: 10,
            status: "reading",
            updatedAt: "2026-12-23T12:00:00Z",
          })
        }
        expect(String(input)).toContain("/books/b1/progress")
        return new Response(null, { status: 204 })
      }
    )
    vi.stubGlobal("fetch", fetchMock)

    await expect(getReadingProgress("b1")).resolves.toBeNull()

    await putReadingProgress(
      "b1",
      {
        locationType: "epub",
        locationVersion: 1,
        location: "{}",
        percent: 10,
        status: "reading",
      },
      { keepalive: true }
    )
    const putInit = fetchMock.mock.calls[1][1] as RequestInit
    expect(putInit.keepalive).toBe(true)
    expect(putInit.signal).toBeUndefined()
    expect(new Headers(putInit.headers).get("Authorization")).toBe("Bearer tok")
  })

  it("applyTokens records access token expiry", () => {
    applyTokens(tokens("a", "r", "2026-12-23T14:15:16Z"))
    expect(getAccessTokenExpiresAtMs()).toBe(Date.parse("2026-12-23T14:15:16Z"))
  })

  it("propagates a temporary refresh failure from apiRequest", async () => {
    setAccessToken("old")
    setRefreshToken("r1")
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).endsWith("/auth/refresh")) {
          return jsonResponse(429, { title: "rate limited" })
        }
        return jsonResponse(401, { title: "expired" })
      })
    )

    await expect(apiRequest("/catalog/books/my")).rejects.toBeInstanceOf(ApiError)
    expect(getRefreshToken()).toBe("r1")
  })
})
