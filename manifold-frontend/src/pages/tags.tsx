import * as React from "react"
import {
  RiPencilLine,
  RiPriceTag3Line,
  RiDeleteBinLine,
} from "@remixicon/react"
import { toast } from "sonner"

import { TagForm } from "@/components/tag-form"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Skeleton } from "@/components/ui/skeleton"
import {
  useCreateTag,
  useDeleteTag,
  useTags,
  useUpdateTag,
} from "@/hooks/use-library"
import type { Tag } from "@/lib/api/types"
import type { TagValues } from "@/lib/tag-schemas"

export function TagsPage() {
  const tags = useTags()
  const createTag = useCreateTag()
  const updateTag = useUpdateTag()
  const deleteTag = useDeleteTag()

  const [editing, setEditing] = React.useState<Tag | null>(null)
  const [pendingDelete, setPendingDelete] = React.useState<Tag | null>(null)
  // Remounting the create form is the simplest reliable reset after a success.
  const [createFormKey, setCreateFormKey] = React.useState(0)

  const handleCreate = async (values: TagValues) => {
    const tag = await createTag.mutateAsync(values)
    setCreateFormKey((key) => key + 1)
    toast.success(`Created “${tag.name}”.`)
  }

  const handleUpdate = async (values: TagValues) => {
    if (editing === null) {
      return
    }

    const tag = await updateTag.mutateAsync({ id: editing.id, payload: values })
    setEditing(null)
    toast.success(`Updated “${tag.name}”.`)
  }

  const handleDelete = async () => {
    if (pendingDelete === null) {
      return
    }

    try {
      await deleteTag.mutateAsync(pendingDelete.id)
      toast.success(`Deleted “${pendingDelete.name}”.`)
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not delete the tag."
      )
    } finally {
      setPendingDelete(null)
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 p-4 sm:p-6">
      <div>
        <h1 className="font-heading text-3xl tracking-tight">Tags</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Tags group books and drive the filter on the library page.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>New tag</CardTitle>
          <CardDescription>
            Names are unique per account; a duplicate comes back as a 409.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <TagForm
            defaultValues={{ name: "", colorHex: "#C2410C" }}
            isSubmitting={createTag.isPending}
            key={createFormKey}
            submitLabel="Create tag"
            onSubmit={handleCreate}
          />
        </CardContent>
      </Card>

      {tags.isPending ? (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : null}

      {tags.isError ? (
        <div className="flex items-center justify-between gap-4 rounded-xl border border-dashed border-border px-4 py-6">
          <p className="text-sm text-muted-foreground">
            {tags.error instanceof Error
              ? tags.error.message
              : "Could not load your tags."}
          </p>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void tags.refetch()}
          >
            Try again
          </Button>
        </div>
      ) : null}

      {tags.isSuccess && tags.data.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border px-6 py-12 text-center">
          <RiPriceTag3Line className="size-7 text-muted-foreground" />
          <p className="font-heading text-lg">No tags yet</p>
          <p className="max-w-sm text-sm text-muted-foreground">
            Create one above, then attach it while uploading a book.
          </p>
        </div>
      ) : null}

      {tags.isSuccess && tags.data.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {tags.data.map((tag) => (
            <li
              className="flex items-center gap-3 rounded-xl border border-border px-4 py-3"
              key={tag.id}
            >
              <span
                aria-hidden
                className="size-3 shrink-0 rounded-full"
                style={{ backgroundColor: tag.colorHex }}
              />
              <span className="flex-1 truncate text-sm font-medium">
                {tag.name}
              </span>
              <span className="hidden font-mono text-xs text-muted-foreground sm:block">
                {tag.colorHex}
              </span>
              <Button
                aria-label={`Edit ${tag.name}`}
                size="icon-sm"
                variant="ghost"
                onClick={() => setEditing(tag)}
              >
                <RiPencilLine />
              </Button>
              <Button
                aria-label={`Delete ${tag.name}`}
                size="icon-sm"
                variant="ghost"
                onClick={() => setPendingDelete(tag)}
              >
                <RiDeleteBinLine />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}

      <Dialog
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) {
            setEditing(null)
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit tag</DialogTitle>
            <DialogDescription>
              Renaming affects every book carrying this tag.
            </DialogDescription>
          </DialogHeader>
          {editing !== null ? (
            <TagForm
              defaultValues={{
                name: editing.name,
                colorHex: editing.colorHex,
              }}
              isSubmitting={updateTag.isPending}
              key={editing.id}
              onCancel={() => setEditing(null)}
              submitLabel="Save changes"
              onSubmit={handleUpdate}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPendingDelete(null)
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{pendingDelete?.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              The tag is removed from every book that carries it. The books
              themselves stay in your library.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleteTag.isPending}
              variant="destructive"
              onClick={() => void handleDelete()}
            >
              {deleteTag.isPending ? "Deleting…" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
