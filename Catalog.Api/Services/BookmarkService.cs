using Catalog.Api.Contracts;
using Catalog.Api.Database;
using Catalog.Api.Database.Entities;
using Catalog.Api.Errors;
using ErrorOr;
using Microsoft.EntityFrameworkCore;

namespace Catalog.Api.Services;

public sealed record BookmarkCreateResult(BookmarkResponse Bookmark, bool Created);

public interface IBookmarkService
{
    Task<ErrorOr<List<BookmarkResponse>>> GetAllAsync(
        Guid bookId, Guid userId, CancellationToken ct = default);

    Task<ErrorOr<BookmarkCreateResult>> CreateAsync(
        Guid bookId, CreateBookmarkRequest request, Guid userId, CancellationToken ct = default);

    Task<ErrorOr<Success>> DeleteAsync(
        Guid bookId, Guid bookmarkId, Guid userId, CancellationToken ct = default);
}

public sealed class BookmarkService(
    CatalogDbContext context,
    TimeProvider timeProvider,
    ILogger<BookmarkService> logger) : IBookmarkService
{
    public async Task<ErrorOr<List<BookmarkResponse>>> GetAllAsync(
        Guid bookId, Guid userId, CancellationToken ct = default)
    {
        var ownsBook = await context.Books
            .AsNoTracking()
            .AnyAsync(x => x.Id == bookId && x.UserId == userId, ct);

        if (!ownsBook)
        {
            return CatalogErrors.Book.NotFound;
        }

        var bookmarks = await context.Bookmarks
            .AsNoTracking()
            .Where(x => x.BookId == bookId && x.UserId == userId)
            .OrderBy(x => x.CreatedAt)
            .ThenBy(x => x.Id)
            .ToListAsync(ct);

        return bookmarks.Select(BookmarkResponse.FromEntity).ToList();
    }

    public async Task<ErrorOr<BookmarkCreateResult>> CreateAsync(
        Guid bookId, CreateBookmarkRequest request, Guid userId, CancellationToken ct = default)
    {
        var ownsBook = await context.Books
            .AsNoTracking()
            .AnyAsync(x => x.Id == bookId && x.UserId == userId, ct);

        if (!ownsBook)
        {
            return CatalogErrors.Book.NotFound;
        }

        var existing = await context.Bookmarks
            .AsNoTracking()
            .FirstOrDefaultAsync(x =>
                x.UserId == userId &&
                x.BookId == bookId &&
                x.LocationType == request.LocationType &&
                x.Location == request.Location, ct);

        if (existing is not null)
        {
            return new BookmarkCreateResult(BookmarkResponse.FromEntity(existing), false);
        }

        var bookmark = new Bookmark
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            BookId = bookId,
            LocationType = request.LocationType,
            LocationVersion = request.LocationVersion,
            Location = request.Location,
            CreatedAt = timeProvider.GetUtcNow()
        };

        try
        {
            await context.Bookmarks.AddAsync(bookmark, ct);
            await context.SaveChangesAsync(ct);
        }
        catch (DbUpdateException ex)
        {
            logger.LogError(ex,
                "Failed to save bookmark for book {BookId} and user {UserId}", bookId, userId);
            context.ChangeTracker.Clear();

            var stillOwnsBook = await context.Books
                .AsNoTracking()
                .AnyAsync(x => x.Id == bookId && x.UserId == userId, ct);

            if (!stillOwnsBook)
            {
                return CatalogErrors.Book.NotFound;
            }

            return CatalogErrors.Bookmark.FailedToCreate;
        }

        return new BookmarkCreateResult(BookmarkResponse.FromEntity(bookmark), true);
    }

    public async Task<ErrorOr<Success>> DeleteAsync(
        Guid bookId, Guid bookmarkId, Guid userId, CancellationToken ct = default)
    {
        var ownsBook = await context.Books
            .AsNoTracking()
            .AnyAsync(x => x.Id == bookId && x.UserId == userId, ct);

        if (!ownsBook)
        {
            return CatalogErrors.Book.NotFound;
        }

        var rows = await context.Bookmarks
            .Where(x => x.Id == bookmarkId && x.BookId == bookId && x.UserId == userId)
            .ExecuteDeleteAsync(ct);

        return rows == 0 ? CatalogErrors.Bookmark.NotFound : Result.Success;
    }
}
