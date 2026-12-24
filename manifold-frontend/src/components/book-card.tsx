import { Link, useNavigate } from "react-router-dom"
import {
  RiBookOpenLine,
  RiDeleteBinLine,
  RiExternalLinkLine,
  RiMoreLine,
} from "@remixicon/react"

import { BookCover } from "@/components/book-cover"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import type { Book } from "@/lib/api/types"
import { formatAuthors, formatPageCount } from "@/lib/book-format"
import { READER_MESSAGES } from "@/lib/reader/messages"
import { getContrastTextColor } from "@/lib/utils"

export function BookCard({
  book,
  onDelete,
}: {
  book: Book
  onDelete: (book: Book) => void
}) {
  const navigate = useNavigate()

  return (
    <Card className="h-full gap-3 p-0">
      <Link
        className="block aspect-2/3 overflow-hidden bg-muted"
        to={`/books/${book.id}`}
      >
        <BookCover className="h-full w-full" src={book.coverUrl} />
      </Link>

      <CardHeader className="gap-1 px-4">
        <div className="flex items-start justify-between gap-2">
          <CardTitle className="line-clamp-2">
            <Link className="hover:underline" to={`/books/${book.id}`}>
              {book.title}
            </Link>
          </CardTitle>

          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  aria-label={`Actions for ${book.title}`}
                  size="icon-sm"
                  variant="ghost"
                />
              }
            >
              <RiMoreLine />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-40">
              <DropdownMenuItem
                onClick={() => navigate(`/books/${book.id}/read`)}
              >
                <RiBookOpenLine />
                {READER_MESSAGES.read}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => navigate(`/books/${book.id}`)}>
                <RiExternalLinkLine />
                Open
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onDelete(book)}>
                <RiDeleteBinLine />
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <p className="truncate text-sm text-muted-foreground">
          {formatAuthors(book.authors)}
        </p>
      </CardHeader>

      <CardContent className="flex flex-wrap items-center gap-1.5 px-4 pb-4">
        {book.tags.map((tag) => (
          <Badge
            className="gap-1 border-transparent"
            key={tag.id}
            style={{
              backgroundColor: tag.colorHex,
              color: getContrastTextColor(tag.colorHex),
            }}
          >
            {tag.name}
          </Badge>
        ))}
        {typeof book.pageCount === "number" && book.pageCount > 0 ? (
          <span className="ml-auto text-xs text-muted-foreground">
            {formatPageCount(book.pageCount)}
          </span>
        ) : null}
      </CardContent>
    </Card>
  )
}
