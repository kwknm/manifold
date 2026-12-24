# Manifold – upload, read, and track your e-book library

Manifold is an e-book library with a .NET microservice backend and a browser frontend. Users can upload books (EPUB, FB2, PDF), automatically extract metadata (title, author, ISBN, page count, cover), store files in object storage, maintain a personal catalog with tags, and read books online with saved reading progress.

## Features

- **Upload books** in EPUB, FB2, and PDF formats via streaming multipart requests
- **Automatic metadata extraction** — title, author, ISBN, page count, and cover
- **Cover handling**:
  - PDF — first page is rendered to a JPEG (PDFium)
  - EPUB / FB2 — cover image is extracted from the file; broken EPUB2 cover metadata (href instead of manifest ID) is repaired automatically
  - If no cover is found or it is not a raster image — a deterministic abstract placeholder is generated (SkiaSharp)
  - Covers are stored in a dedicated SeaweedFS bucket `covers`
- **Personal catalog** with tags (colored) and per-user data isolation
- **Online reader** for EPUB, PDF, FB2 and FB2.ZIP: client-side rendering (`epubjs`, `pdfjs-dist`, DOMPurify for FB2), table of contents, display settings, keyboard/mobile navigation
- **Reading progress**: position, percentage and `reading`/`finished` status saved in `catalog-db`; "Continue reading" section in the library
- **Reading plans**: day-by-day schedule from available minutes, date exceptions, reading speed and optional deadline; preview with deficit and extra-minutes suggestion, active plan card, recalc of today/future days from current progress, automatic closing when the book is finished; volume in words is computed on upload or in background for old books (EPUB/FB2 exact, PDF estimated at 250 words per page); a **Today** widget on the library home screen aggregates today's goal and remaining words across all active plans with a per-book breakdown
- **Bookmarks and notes**: one-click bookmarks of the current position; text selections become quotes with inline highlights in EPUB, FB2 and PDF (PDF renders a pdf.js `TextLayer` over the canvas) plus optional comments; right-side `Bookmarks & notes` panel with jump/edit/delete; stored per user in `Catalog.Api` and removed with the book
- **Public reviews**: each user can leave one review per book from their own library, with a `0.5–5` rating in `0.5` steps, text and selected own quotes; the shared feed (`/reviews`) is visible to all signed-in users and shows the reviewer's `userName`, cover, title, review, rating and chosen quotes — never the book file, email/userId or note comments/locations; idempotent likes, owner edit/delete, cascade on book deletion; React SPA: `/reviews` page and a `Your review` section on the book page
- **Media security**: book scripts are disabled (sandbox + CSP), external resources/links are stripped, production build ships a strict CSP
- **JWT authentication** with refresh tokens and PBKDF2 password hashing

## Tech stack

- **.NET 10** (C#) — all services
- **.NET Aspire** — orchestration, service discovery, health checks, OpenTelemetry
- **ASP.NET Core (Minimal APIs + Carter)** — REST API
- **gRPC** — inter-service communication (proto contracts in `Shared.Protos`)
- **PostgreSQL + EF Core 10** — data storage (migrations are applied automatically on startup)
- **SeaweedFS** (S3-compatible API) — object storage for book files and covers
- **YARP** — API gateway with prefix-based routing
- **FluentValidation**, **ErrorOr** — request validation and result types
- **VersOne.Epub**, **PdfPig**, **PDFtoImage**, **SkiaSharp** — book parsing and cover rendering
- **React 19 + TypeScript + Vite**, **TanStack Query**, **Base UI**, **Vitest**, **Playwright** — frontend and tests
- **epubjs**, **pdfjs-dist**, **fflate**, **DOMPurify**, **Zod** — browser readers and validation

## Architecture

```
                    ┌──────────┐
  Client ─────────▶ │  Gateway │  (YARP, port 3000)
                    └────┬─────┘
                         │
         ┌───────────────┼────────────────┐
         │               │                │
  ┌──────▼─────┐  ┌──────▼──────┐  ┌──────▼─────────┐
  │  Auth.Api  │  │ Catalog.Api │  │ BookMetadata   │
  │  (REST)    │  │  (REST)     │  │ .Grpc          │
  └──────┬─────┘  └──────┬──────┘  └──────┬─────────┘
         │               │         ┌──────▼─────┐
         │               └────────▶│ Storage.Grpc│
         │                         └──────┬─────┘
         │                                │
   ┌────▼─────┐   ┌──────────┐   ┌───────▼─────────┐
   │ users-db │   │ catalog- │   │ storage-db      │
   │ (Postgres│   │ db       │   │ (Postgres)      │
   └──────────┘   └──────────┘   └────────┬────────┘
                                          │
                                   ┌──────▼──────┐
                                   │ SeaweedFS   │
                                   │ books/covers│
                                   └─────────────┘
```

### Book upload flow

1. Client sends a multipart request to `POST /api/catalog/books`
2. `Catalog.Api` streams the file to `Storage.Grpc` → SeaweedFS bucket `books`, getting a `file_id` back
3. `Catalog.Api` requests metadata from `BookMetadata.Grpc`, passing only `file_id` (the file itself is not re-transferred):
   - `BookMetadata.Grpc` downloads the book from `Storage.Grpc` (`DownloadFile`)
   - the book is parsed, metadata and word volume are extracted, the cover is extracted (or generated as a placeholder)
   - the cover is uploaded to `Storage.Grpc` → SeaweedFS bucket `covers`
   - `cover_file_id`, `word_count` and `word_count_is_estimated` are returned together with the rest of the metadata
4. `Catalog.Api` stores the book in the personal catalog (`catalog-db`)

### Trust boundary

Only the gateway (port 3000) is exposed externally; it routes `/api/auth/**` and `/api/catalog/**`. `Storage.Grpc` and `BookMetadata.Grpc` are internal-only and must not be published. For a public deployment, add service-to-service authentication before exposing them directly.

## Services

| Service | Type | Purpose |
|---|---|---|
| **Auth.Api** | REST `/api/auth` | Registration, login, logout, token refresh |
| **Catalog.Api** | REST `/api/catalog` | Personal book catalog, tags, reading progress, reading plans and reviews |
| **manifold-frontend** | React SPA | Library, upload/edit screens and online reader |
| **BookMetadata.Grpc** | gRPC | Metadata and cover extraction (EPUB, FB2, PDF) |
| **Storage.Grpc** | gRPC | Streaming upload of books (`books` bucket) and covers (`covers` bucket) to SeaweedFS, file metadata in PostgreSQL |
| **BookTracking.AppHost** | Aspire | Orchestration: PostgreSQL ×3, SeaweedFS, gateway, all services with dependencies and health checks |

## HTTP API

All catalog endpoints require a `Bearer` access token.

| Method | Path | Description |
|---|---|---|
| POST | `/api/auth/register` | Register a user |
| POST | `/api/auth/login` | Issue access + refresh tokens |
| POST | `/api/auth/refresh` | Rotate a refresh token |
| POST | `/api/auth/logout` | Revoke a refresh token |
| GET | `/api/auth/me` | Current user profile |
| POST | `/api/catalog/books` | Upload a book (multipart: `File` required, `TagIds` optional, comma-separated) |
| GET | `/api/catalog/books/my` | Paged catalog: `page`, `pageSize`, `search`, `tagIds` |
| GET | `/api/catalog/books/{id}` | Book details |
| GET | `/api/catalog/books/{id}/file` | Presigned download URL and file metadata (`url`, `fileName`, `contentType`, `sizeBytes`) |
| PATCH | `/api/catalog/books/{id}` | Partial update: `title`, `authors`, `isbn`, `tagIds` |
| DELETE | `/api/catalog/books/{id}` | Delete a book, its files and reading progress |
| GET | `/api/catalog/books/{id}/progress` | Reading progress (`200`) or `204` when unread; `404` for missing/foreign book |
| PUT | `/api/catalog/books/{id}/progress` | Idempotent upsert of `locationType`, `locationVersion: 1`, `location`, `percent`, `status` |
| DELETE | `/api/catalog/books/{id}/progress` | Reset progress to `unread` (idempotent `204`) |
| GET | `/api/catalog/books/{id}/bookmarks` | List this user's bookmarks for a book (`CreatedAt ASC, Id ASC`) |
| POST | `/api/catalog/books/{id}/bookmarks` | Save a bookmark at the current position; `201` for a new one, `200` with the existing record for the same location |
| DELETE | `/api/catalog/books/{id}/bookmarks/{bookmarkId}` | Delete a bookmark (`204`; `404` when missing or foreign) |
| GET | `/api/catalog/books/{id}/notes` | List this user's notes for a book (`CreatedAt ASC, Id ASC`) |
| POST | `/api/catalog/books/{id}/notes` | Create a note with a quote and/or comment (`201`) |
| PUT | `/api/catalog/books/{id}/notes/{noteId}` | Update only `quote`/`comment` and `updatedAt` (`200`; location is immutable) |
| DELETE | `/api/catalog/books/{id}/notes/{noteId}` | Delete a note (`204`; `404` when missing or foreign) |
| GET | `/api/catalog/reviews` | Public feed of all users' reviews ordered by `CreatedAt DESC, Id DESC`; paged with `page`, `pageSize` |
| GET | `/api/catalog/books/{id}/review` | Own review for a book (`200`) or `204` when none; `404` for missing/foreign book |
| POST | `/api/catalog/books/{id}/review` | Create a review (`201`); `400` (`errors` or `Review.InvalidQuotes`), `404`, `409` (`Review.AlreadyExists`) |
| PUT | `/api/catalog/reviews/{reviewId}` | Update own review (`200`); `400`, `404` (`Review.NotFound`) |
| DELETE | `/api/catalog/reviews/{reviewId}` | Delete own review (`204`); `404` |
| PUT | `/api/catalog/reviews/{reviewId}/like` | Idempotent like (`200` with `likesCount`, `isLikedByMe`); `404` |
| DELETE | `/api/catalog/reviews/{reviewId}/like` | Idempotent unlike (`200` with `likesCount`, `isLikedByMe`); `404` |
| GET | `/api/catalog/books/continue-reading?limit=6` | Books with status `reading` ordered by `UpdatedAt DESC, Id ASC` (limit clamped 1…20) |
| GET | `/api/catalog/books/plans/today` | Combined today goal across all active reading plans (per-plan time zones) with per-book items; `200` with empty items when none |
| GET | `/api/catalog/books/{id}/reading-volume` | Word volume state (`pending`/`running`/`failed`/`ready`); starts background analysis for old books |
| POST | `/api/catalog/books/{id}/plan/preview` | Preview a reading schedule without saving; returns feasibility, deficit, suggested extra minutes and days |
| PUT | `/api/catalog/books/{id}/plan` | Create or update the active reading plan (today and future days are rebuilt, past days preserved) |
| GET | `/api/catalog/books/{id}/plan` | Active plan with computed day statuses and today goal; `204` when there is no active plan |
| POST | `/api/catalog/books/{id}/plan/recalculate` | Recalculate today and future days from saved conditions and current progress |
| DELETE | `/api/catalog/books/{id}/plan` | Delete the active plan (`204`) |
| GET | `/api/catalog/tags` | List tags |
| POST | `/api/catalog/tags` | Create a tag |
| PUT | `/api/catalog/tags/{id}` | Update a tag |
| DELETE | `/api/catalog/tags/{id}` | Delete a tag |

`GET /api/catalog/books/my` returns `{ items, page, pageSize, totalCount, totalPages, hasNextPage }`.
`PATCH` uses partial semantics: a missing field is left unchanged, an empty `authors`/`tagIds` array clears it.
`GET /file` returns a short-lived presigned URL; the browser downloads book bytes directly from SeaweedFS with `fetch(url, { mode: "cors", credentials: "omit" })` and never sends the `Authorization` header to S3. The `books` bucket gets a CORS rule for `Seaweed:CorsAllowedOrigins` at `Storage.Grpc` startup (`StorageBootstrap`); covers use `<img>` and do not need CORS.
Reader progress `location` is an opaque client JSON string (≤2048 chars); the backend validates `locationType` (`epub`/`pdf`/`fb2`), `locationVersion == 1`, `percent` `0…100`, and `status` (`reading`/`finished`). `percent: null` updates the location while keeping the stored percentage.

Bookmarks and notes use the same opaque `location` contract (`locationType` `epub`/`pdf`/`fb2`, `locationVersion: 1`, non-blank JSON string ≤2048 chars, stored unchanged). Each note has nullable `quote` and `comment` (≤4000 chars each, checked before trimming); at least one must be non-blank after trimming, and stored values are trimmed with blank values saved as `null`. Creating a bookmark for an existing `(userId, bookId, locationType, location)` returns that record with `200`; a new bookmark returns `201`. Foreign or missing books, and a bookmark/note whose `bookId` does not match its route or belongs to another user, return `404`. Deleting a book cascades to its bookmarks and notes. Client-side note locations extend the base location with anchor offsets (`pdf` `page` + `start`/`end` in the `.textLayer` text concatenation; `fb2` `sectionIndex`/`scrollRatio` + `start`/`end` from the section text start; EPUB range CFI), while bookmarks store the base location.

Reviews: one review per user per own book (`UserId, BookId` unique, race returns `409 Review.AlreadyExists`); `content` ≤4000 chars checked before trim, non-blank after trim and stored trimmed; `rating` `0.5–5` in `0.5` steps; `quoteNoteIds` accepts only the author's notes of the same book with a non-empty `Quote` (`400 Review.InvalidQuotes`, duplicates deduplicated; `null`/`[]` on `PUT` clears quotes). The `ReviewQuotes` link stores only `(ReviewId, BookNoteId)` and public quote text is read live from `BookNote.Quote`, so editing a note quote updates the review and deleting a note (or clearing its quote) removes it; deleting a book cascades reviews, likes and quote links. `Reviews.AuthorName` is a 64-char snapshot of the JWT claim `ClaimTypes.Name`/`unique_name` taken on create (never from the request body; unchanged on `PUT`). The public response contains only `id`, `bookTitle`, `coverUrl` (batch presign for `CoverFileId` only, graceful `null` on storage failure), `authorName`, `content`, `rating`, `quotes`, `likesCount`, `isLikedByMe`, `isMine`, timestamps; `bookId` and `quoteNoteIds` are returned only for own reviews (`null`/`[]` for foreign ones); `email`, `userId`, book file fields and note `comment`/`location` are never returned. The feed is public to all signed-in users (still Bearer-protected): all catalog endpoints require an access token, including `/api/catalog/reviews`.

## gRPC contracts (`Shared.Protos`)

- `files.proto` — service `Files`: `UploadBook`, `UploadCover` (streaming upload), `DownloadFile` (streaming download), `DeleteFile`, `GetPresignedUrl`, `GetPresignedUrls`
- `metadata.proto` — service `Metadata`: `FetchBookMetadata` (metadata, volume and cover extraction; response includes `word_count` and `word_count_is_estimated`) and `GetReadingStats` (word volume for an existing stored file; file format is resolved from the stored file name and content type in the first `DownloadFile` chunk, never from the caller)

Reading plan date rules: dates are calendar `DateOnly` values interpreted in the plan's IANA time zone (`timeZone`, fixed after creation). Start and weekdays must be specified; weekday minutes are 0–720, reading speed 50–500 words/min. A plan is not saved when the deadline/horizon is unreachable; the preview returns `shortfallMinutes` and an exact `suggestedExtraMinutesPerDay` (binary search over active days with the 720-minute cap), or warns when even the cap is insufficient. `409` responses use `code: "BookVolumePending" | "BookVolumeFailed"` with `retryAfterSeconds`, or `code: "BookFinished"`; `422` is used for unavailable volume and unreachable/out-of-window constraints.

`ReadingVolume` configuration: `ReadingVolume:TimeoutSeconds` (default 120, range 10–600) and `ReadingVolume:MaxConcurrent` (default 1) control background volume analysis; failures use exponential backoff (30s up to 1h) and are retried only on the next explicit request after `retryAfterSeconds`.

## Getting started

1. Install the .NET SDK 10 (`global.json` pins `10.0.302`).
2. Run the orchestrator:

   ```
   dotnet run --project BookTracking.AppHost
   ```

3. Aspire starts PostgreSQL, SeaweedFS, and all services.
4. The API is available through the gateway on port 3000:
   - `/api/auth/**` — Auth.Api
   - `/api/catalog/**` — Catalog.Api
   - the SeaweedFS Filer UI (`:8888`) and PgWeb (`:5050`) are available for debugging

### Secrets and configuration

The JWT signing key is not stored in `appsettings.json`. In local development it lives in .NET user secrets; both services must use the same value, otherwise `Catalog.Api` rejects tokens issued by `Auth.Api`:

```bash
secret=$(openssl rand -base64 48)
dotnet user-secrets set "Jwt:SecretKey" "$secret" --project Auth.Api
dotnet user-secrets set "Jwt:SecretKey" "$secret" --project Catalog.Api
```

On Windows PowerShell:

```powershell
$secret = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
dotnet user-secrets set "Jwt:SecretKey" $secret --project Auth.Api
dotnet user-secrets set "Jwt:SecretKey" $secret --project Catalog.Api
```

In deployment, provide `Jwt__SecretKey` through the environment or a secret store; user secrets are local-development only.

Set `Seaweed__PresignedUrlUseHttps=true` outside local development; local SeaweedFS runs without TLS, so the default is `false`.

Local `BookTracking.AppHost` fixes the host SeaweedFS S3 port at `8333` (`WithS3(s3Port: 8333)`). SeaweedFS bucket CORS for `books` comes from `Seaweed:CorsAllowedOrigins` (default `http://localhost:5173,http://127.0.0.1:5173`; in deployment set the exact frontend origins via `Seaweed__CorsAllowedOrigins__0=...`, etc.). In environments where the browser cannot reach S3 directly, or the internal and public S3 addresses differ, presigned URLs must be signed with the public endpoint in the same environment (`PresignedUrlUseHttps=true` for HTTPS frontends); rewriting `host` in an already-signed URL breaks the SigV4 signature.

Frontend development (`manifold-frontend`):

```bash
npm install
npm run dev        # copies pdfjs assets, starts Vite on http://localhost:5173
```

Set `VITE_API_BASE_URL=/api` (see `manifold-frontend/.env.example`) to go through the Vite proxy to the gateway on port 3000. Build with `npm run build`; production `index.html` receives the strict CSP meta at build time, and `public/pdfjs/` is generated from `node_modules/pdfjs-dist` by the `predev`/`prebuild` script.

`Auth.Api` rate limits `/register`, `/login` and `/refresh` per client IP (fixed window, `AuthRateLimiting` section). Exceeding a limit returns `429` with a `Retry-After` header. Set `AuthRateLimiting__Enabled=false` only for local debugging or integration tests.

### Example: adding a book

```bash
curl -X POST http://localhost:3000/api/catalog/books \
  -H "Authorization: Bearer <token>" \
  -F "TagIds=<tag-guid>" \
  -F "File=@book.epub;type=application/epub+zip"
```

`File` is required; `TagIds` is optional (comma-separated GUIDs). Title, authors and ISBN are extracted from the uploaded book; the client cannot override them. Max file size is 100 MB.

## Project structure

```
Auth.Api/               # REST authentication service
Catalog.Api/            # REST catalog service (books, tags)
BookMetadata.Grpc/      # gRPC metadata extraction service
BookMetadata.Parsers/   # Parser library (EPUB, FB2, PDF) + cover generation
Storage.Grpc/           # gRPC file storage service (SeaweedFS)
BookTracking.AppHost/   # Aspire orchestrator
BookTracking.ServiceDefaults/  # Shared Aspire settings (telemetry, health checks)
Shared/                 # Common components: gRPC clients, JWT options, content types
Shared.Protos/          # Proto contracts and generated clients
BookMetadata.Tests.Unit/  # Parser unit tests
Catalog.Api.Tests/      # Catalog unit tests and PostgreSQL integration tests
manifold-frontend/      # React + TypeScript reader and library UI
```