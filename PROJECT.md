# Manifold — библиотека электронных книг

Проект для загрузки, чтения и отслеживания библиотеки электронных книг.

## Обзор

Manifold — бэкенд-решение, построенное по микросервисной архитектуре. Пользователи могут загружать книги (EPUB, FB2, PDF), автоматически извлекать метаданные (заголовок, автор, ISBN, количество страниц, обложка), хранить файлы в объектном хранилище и вести личный каталог книг с тегами.

## Технологический стек

- **.NET 10** (C#) — все сервисы
- **.NET Aspire** — оркестрация, service discovery, health checks, OpenTelemetry
- **ASP.NET Core (Minimal APIs + Carter)** — REST API
- **gRPC** — межсервисное взаимодействие (proto-контракты в `Shared.Protos`)
- **PostgreSQL + EF Core 10** — хранение данных (миграции применяются автоматически при запуске)
- **MinIO** — объектное хранилище файлов книг
- **YARP** — API-шлюз с маршрутизацией по префиксам
- **JWT (Bearer)** — аутентификация, refresh-токены
- **FluentValidation** — валидация запросов
- **ErrorOr** — результатные типы для обработки ошибок
- **VersOne.Epub**, **PdfPig** — парсинг EPUB и PDF

## Архитектура

```
                    ┌──────────┐
  Клиент ─────────▶ │  Gateway │  (YARP, порт 3000)
                    └────┬─────┘
                         │
        ┌────────────────┼─────────────────┐
        │                │                 │
 ┌──────▼─────┐   ┌──────▼──────┐   ┌──────▼─────────┐
 │  Auth.Api  │   │ Catalog.Api │   │  BookMetadata  │
 │  (REST)    │   │  (REST)     │   │  .Grpc        │
 └──────┬─────┘   └──────┬──────┘   └──────┬─────────┘
        │                │                 │
        │                │         ┌──────▼─────┐
        │                └────────▶│ Storage.Grpc│
        │                          └──────┬─────┘
        │                                 │
   ┌────▼─────┐   ┌──────────┐   ┌────────▼────────┐
   │  users-db│   │ catalog- │   │ storage-db      │
   │ (Postgres)│   │ db       │   │ (Postgres)      │
   └──────────┘   │(Postgres) │   └────────┬────────┘
                  └──────────┘            │
                                    ┌─────▼─────┐
                                    │  MinIO    │
                                    └───────────┘
```

## Сервисы

### Auth.Api (REST, `/api/auth`)
Аутентификация и регистрация пользователей:
- Регистрация, вход, выход, обновление токенов
- Пароли хешируются через PBKDF2
- JWT access-токены + refresh-токены в БД
- Использует Carter-модули (`Modules/AuthModule.cs`)

### Catalog.Api (REST, `/api/catalog`)
Личный каталог книг, тегов, прогресса чтения, заметок и планов:
- CRUD книг: заголовок, авторы, ISBN, файл, обложка; удаление книги с очисткой файлов в объектном хранилище
- Пагинация (`page`, `pageSize`), поиск по названию/автору, фильтр по тегам
- CRUD тегов (с цветом `ColorHex`), привязка тегов к книге (`TagIds`)
- Прогресс чтения: `GET/PUT/DELETE /books/{id}/progress` и `GET /books/continue-reading`
- Закладки и заметки: `GET/POST/DELETE /books/{id}/bookmarks`, `GET/POST/PUT/DELETE /books/{id}/notes`; позиции, цитаты и комментарии с фильтрацией по пользователю и каскадным удалением вместе с книгой
- Рецензии: `GET /reviews`, `GET/POST /books/{id}/review`, `PUT/DELETE /reviews/{reviewId}`, `PUT/DELETE /reviews/{reviewId}/like`; одна рецензия пользователя на книгу своей библиотеки, оценка 0.5–5, свои цитаты, лайки; публичная лента для всех вошедших пользователей показывает `userName` автора рецензии, обложку, название, рецензию, оценку и цитаты без файла книги и без email/userId автора; каскадное удаление вместе с книгой
- Планы чтения: `GET /books/plans/today` — сводка «Сегодня» по всем активным планам (виджет `Today` на главной библиотеки)
- Книги и теги привязаны к `UserId` — изоляция данных пользователей
- `manifold-frontend` — React-приложение: библиотека, страница `/reviews` с публичной лентой рецензий, загрузка и онлайн-читалка EPUB/PDF/FB2 с выделением цитат, подсветкой и панелью закладок и заметок

### BookMetadata.Grpc (gRPC)
Извлечение метаданных из загруженных книг:
- Принимает `file_id` (без повторной пересылки файла через сеть)
- Скачивает файл из Storage.Grpc (`DownloadFile`) и парсит метаданные (EPUB, FB2, PDF)
- Возвращает заголовок, автора, ISBN, количество страниц и обложку
- Обложка: EPUB/FB2 — извлекается из файла, при отсутствии генерируется плейсхолдер (SkiaSharp);
  PDF — рендер первой страницы (PDFtoImage/PDFium). Обложка загружается в Storage.Grpc (бакет `covers`) и возвращается как `cover_file_id`

### Storage.Grpc (gRPC)
Хранение файлов в SeaweedFS:
- Потоковая загрузка файлов книги (бакет `books`) и обложек (`UploadCover`, бакет `covers`)
- Потоковое скачивание файла книги (`DownloadFile`) для BookMetadata, удаление файла (`DeleteFile`)
- Запись метаданных файла (bucket, object name, content type, размер) в PostgreSQL
- Создание бакетов и CORS-правила `books` для браузерного чтения при старте (`Seaweed:CorsAllowedOrigins`)

### BookTracking.AppHost
Aspire-оркестратор: PostgreSQL (3 базы), MinIO, gateway, все сервисы с зависимостями и health checks.

## Данные

- `users-db` — пользователи и refresh-токены
- `catalog-db` — книги (включая объём `WordCount` и статус фонового добора), теги, прогресс чтения (`ReadingProgress`), планы чтения (`ReadingPlans`, `ReadingPlanDays`), закладки (`Bookmarks`), заметки (`BookNotes`) и рецензии (`Reviews`, `ReviewLikes`, `ReviewQuotes`)
- `storage-db` — метаданные файлов в SeaweedFS

## Как запустить

1. Установите .NET SDK 10 (`global.json` — версия `10.0.302`).
2. Запустите оркестратор:

   ```
   dotnet run --project BookTracking.AppHost
   ```

3. Aspire поднимет PostgreSQL, SeaweedFS и все сервисы.
4. API доступен через gateway на порту 3000:
   - `/api/auth/**` — Auth.Api
   - `/api/catalog/**` — Catalog.Api
   - SeaweedFS S3 (`localhost:8333`)/Filer и PgWeb (порт 5050) доступны для отладки.
5. Frontend: `cd manifold-frontend && npm install && npm run dev` (прокси `/api` на gateway при `VITE_API_BASE_URL=/api`).

## gRPC-контракты (`Shared.Protos`)

- `files.proto` — сервис `Files.UploadBook`/`UploadCover` (потоковая загрузка), `DownloadFile` (потоковое скачивание), `DeleteFile`
- `metadata.proto` — сервис `Metadata.FetchBookMetadata` (извлечение метаданных, объёма в словах и обложки по `file_id`) и `GetReadingStats` (подсчёт объёма старой книги по сохранённому файлу; формат берётся из метаданных первого чанка `DownloadFile`)

## Структура репозитория

```
Auth.Api/               # REST-сервис аутентификации
Catalog.Api/            # REST-сервис каталога, прогресса и планов чтения
BookMetadata.Grpc/      # gRPC-сервис извлечения метаданных
BookMetadata.Parsers/   # Библиотека парсеров (EPUB, FB2, PDF)
Storage.Grpc/           # gRPC-сервис хранения файлов (SeaweedFS)
BookTracking.AppHost/   # Aspire-оркестратор
BookTracking.ServiceDefaults/  # Общие настройки Aspire (telemetry, health checks)
Shared/                 # Общие компоненты: клиенты gRPC, опции JWT, расширения
Shared.Protos/          # proto-контракты и сгенерированные клиенты
Catalog.Api.Tests/      # Unit- и integration-тесты Catalog.Api (PostgreSQL)
manifold-frontend/      # React-интерфейс библиотеки и читалки
```