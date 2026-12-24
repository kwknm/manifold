import { apiRequest } from "@/lib/api/client"
import type { Tag, TagPayload } from "@/lib/api/types"

export function getTags(signal?: AbortSignal): Promise<Tag[]> {
  return apiRequest<Tag[]>("/catalog/tags", { signal })
}

export function createTag(payload: TagPayload): Promise<Tag> {
  return apiRequest<Tag>("/catalog/tags", { method: "POST", body: payload })
}

export function updateTag(id: string, payload: TagPayload): Promise<Tag> {
  return apiRequest<Tag>(`/catalog/tags/${id}`, {
    method: "PUT",
    body: payload,
  })
}

export function deleteTag(id: string): Promise<void> {
  return apiRequest<void>(`/catalog/tags/${id}`, { method: "DELETE" })
}
