using Catalog.Api.Contracts;
using Catalog.Api.Database;
using Catalog.Api.Database.Entities;
using Catalog.Api.Errors;
using ErrorOr;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using Shared.Clients;

namespace Catalog.Api.Services;

public interface IReviewService
{
    Task<PagedResponse<ReviewResponse>> GetPublicAsync(
        GetReviewsQuery query, Guid viewerUserId, CancellationToken ct = default);

    Task<ErrorOr<ReviewLookup>> GetOwnForBookAsync(
        Guid bookId, Guid userId, CancellationToken ct = default);

    Task<ErrorOr<ReviewResponse>> CreateAsync(
        Guid bookId, CreateReviewRequest request, Guid userId, string? authorUserName,
        CancellationToken ct = default);

    Task<ErrorOr<ReviewResponse>> UpdateAsync(
        Guid reviewId, UpdateReviewRequest request, Guid userId, CancellationToken ct = default);

    Task<ErrorOr<Success>> DeleteAsync(
        Guid reviewId, Guid userId, CancellationToken ct = default);

    Task<ErrorOr<ReviewLikeResponse>> SetLikeAsync(
        Guid reviewId, bool like, Guid userId, CancellationToken ct = default);
}

public sealed class ReviewService(
    CatalogDbContext context,
    IFilesClient filesClient,
    TimeProvider timeProvider,
    ILogger<ReviewService> logger) : IReviewService
{
    private const int MaxPageSize = 100;
    private const int MaxPage = 10_000;

    public async Task<PagedResponse<ReviewResponse>> GetPublicAsync(
        GetReviewsQuery query, Guid viewerUserId, CancellationToken ct = default)
    {
        var page = Math.Clamp(query.Page ?? 1, 1, MaxPage);
        var pageSize = Math.Clamp(query.PageSize ?? 20, 1, MaxPageSize);

        var joined = context.Reviews
            .AsNoTracking()
            .Join(
                context.Books.AsNoTracking(),
                review => review.BookId,
                book => book.Id,
                (review, book) => new { Review = review, book.Title, book.CoverFileId });

        var totalCount = await joined.CountAsync(ct);

        var rows = await joined
            .OrderByDescending(x => x.Review.CreatedAt)
            .ThenByDescending(x => x.Review.Id)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .Select(x => new ReviewRow
            {
                Id = x.Review.Id,
                UserId = x.Review.UserId,
                BookId = x.Review.BookId,
                AuthorName = x.Review.AuthorName,
                Content = x.Review.Content,
                Rating = x.Review.Rating,
                CreatedAt = x.Review.CreatedAt,
                UpdatedAt = x.Review.UpdatedAt,
                BookTitle = x.Title,
                CoverFileId = x.CoverFileId
            })
            .ToListAsync(ct);

        var items = await BuildResponsesAsync(rows, viewerUserId, ct);

        return new PagedResponse<ReviewResponse>
        {
            Items = items,
            Page = page,
            PageSize = pageSize,
            TotalCount = totalCount
        };
    }

    public async Task<ErrorOr<ReviewLookup>> GetOwnForBookAsync(
        Guid bookId, Guid userId, CancellationToken ct = default)
    {
        var ownsBook = await context.Books
            .AsNoTracking()
            .AnyAsync(book => book.Id == bookId && book.UserId == userId, ct);

        if (!ownsBook)
        {
            return CatalogErrors.Book.NotFound;
        }

        var reviewId = await context.Reviews
            .AsNoTracking()
            .Where(review => review.BookId == bookId && review.UserId == userId)
            .Select(review => (Guid?)review.Id)
            .SingleOrDefaultAsync(ct);

        if (reviewId is null)
        {
            return new ReviewLookup(null);
        }

        var row = await LoadRowAsync(reviewId.Value, ct);
        if (row is null)
        {
            return new ReviewLookup(null);
        }

        var responses = await BuildResponsesAsync([row], userId, ct);
        return new ReviewLookup(responses[0]);
    }

    public async Task<ErrorOr<ReviewResponse>> CreateAsync(
        Guid bookId, CreateReviewRequest request, Guid userId, string? authorUserName,
        CancellationToken ct = default)
    {
        var ownsBook = await context.Books
            .AsNoTracking()
            .AnyAsync(book => book.Id == bookId && book.UserId == userId, ct);

        if (!ownsBook)
        {
            return CatalogErrors.Book.NotFound;
        }

        var quoteIdsResult = await ResolveQuoteIdsAsync(bookId, request.QuoteNoteIds, userId, ct);
        if (quoteIdsResult.IsError)
        {
            return quoteIdsResult.Errors;
        }

        var trimmedAuthor = authorUserName?.Trim();
        var authorName = string.IsNullOrEmpty(trimmedAuthor)
            ? "Unknown reader"
            : trimmedAuthor.Length > 64 ? trimmedAuthor[..64] : trimmedAuthor;

        var now = timeProvider.GetUtcNow();
        var review = new Review
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            BookId = bookId,
            AuthorName = authorName,
            Content = request.Content.Trim(),
            Rating = request.Rating,
            CreatedAt = now,
            UpdatedAt = now
        };

        var quoteRows = quoteIdsResult.Value
            .Select(noteId => new ReviewQuote { ReviewId = review.Id, BookNoteId = noteId })
            .ToList();

        try
        {
            await context.Reviews.AddAsync(review, ct);

            if (quoteRows.Count > 0)
            {
                await context.ReviewQuotes.AddRangeAsync(quoteRows, ct);
            }

            await context.SaveChangesAsync(ct);
        }
        catch (DbUpdateException ex) when (
            ex.IsUniqueViolationOn(DbExceptionExtensions.ReviewUserBookIndexName))
        {
            context.ChangeTracker.Clear();

            var stillOwns = await context.Books
                .AsNoTracking()
                .AnyAsync(book => book.Id == bookId && book.UserId == userId, ct);

            return stillOwns ? CatalogErrors.Review.AlreadyExists : CatalogErrors.Book.NotFound;
        }
        catch (DbUpdateException ex)
        {
            logger.LogError(ex, "Failed to create review for book {BookId} and user {UserId}",
                bookId, userId);
            context.ChangeTracker.Clear();

            var stillOwns = await context.Books
                .AsNoTracking()
                .AnyAsync(book => book.Id == bookId && book.UserId == userId, ct);

            return stillOwns ? CatalogErrors.Review.FailedToCreate : CatalogErrors.Book.NotFound;
        }

        return await BuildSingleAsync(review.Id, userId, ct);
    }

    public async Task<ErrorOr<ReviewResponse>> UpdateAsync(
        Guid reviewId, UpdateReviewRequest request, Guid userId, CancellationToken ct = default)
    {
        var review = await context.Reviews
            .SingleOrDefaultAsync(row => row.Id == reviewId && row.UserId == userId, ct);

        if (review is null)
        {
            return CatalogErrors.Review.NotFound;
        }

        var quoteIdsResult = await ResolveQuoteIdsAsync(review.BookId, request.QuoteNoteIds, userId, ct);
        if (quoteIdsResult.IsError)
        {
            return quoteIdsResult.Errors;
        }

        var quoteIds = quoteIdsResult.Value;

        var strategy = context.Database.CreateExecutionStrategy();

        return await strategy.ExecuteAsync<ErrorOr<ReviewResponse>>(async () =>
        {
            try
            {
                await using var tx = await context.Database.BeginTransactionAsync(ct);
                await context.ReviewQuotes
                    .Where(quote => quote.ReviewId == reviewId)
                    .ExecuteDeleteAsync(ct);

                review.Content = request.Content.Trim();
                review.Rating = request.Rating;
                review.UpdatedAt = timeProvider.GetUtcNow();

                if (quoteIds.Length > 0)
                {
                    await context.ReviewQuotes.AddRangeAsync(
                        quoteIds.Select(noteId => new ReviewQuote { ReviewId = reviewId, BookNoteId = noteId }),
                        ct);
                }

                await context.SaveChangesAsync(ct);
                await tx.CommitAsync(ct);
            }
            catch (DbUpdateException ex)
            {
                // DisposeAsync above rolls the transaction back before this catch runs, so the
                // follow-up queries do not hit "current transaction is aborted" (25P02).
                context.ChangeTracker.Clear();

                var stillOwns = await context.Reviews
                    .AsNoTracking()
                    .AnyAsync(row => row.Id == reviewId && row.UserId == userId, ct);

                if (!stillOwns)
                {
                    return CatalogErrors.Review.NotFound;
                }

                if (ex.InnerException is PostgresException { SqlState: "23503" })
                {
                    return CatalogErrors.Review.InvalidQuotes;
                }

                logger.LogError(ex, "Failed to update review {ReviewId}", reviewId);
                return CatalogErrors.Review.FailedToUpdate;
            }

            return await BuildSingleAsync(reviewId, userId, ct);
        });
    }

    public async Task<ErrorOr<Success>> DeleteAsync(
        Guid reviewId, Guid userId, CancellationToken ct = default)
    {
        var rows = await context.Reviews
            .Where(review => review.Id == reviewId && review.UserId == userId)
            .ExecuteDeleteAsync(ct);

        return rows == 0 ? CatalogErrors.Review.NotFound : Result.Success;
    }

    public async Task<ErrorOr<ReviewLikeResponse>> SetLikeAsync(
        Guid reviewId, bool like, Guid userId, CancellationToken ct = default)
    {
        var exists = await context.Reviews
            .AsNoTracking()
            .AnyAsync(review => review.Id == reviewId, ct);

        if (!exists)
        {
            return CatalogErrors.Review.NotFound;
        }

        if (like)
        {
            var alreadyLiked = await context.ReviewLikes
                .AsNoTracking()
                .AnyAsync(row => row.ReviewId == reviewId && row.UserId == userId, ct);

            if (!alreadyLiked)
            {
                var likeRow = new ReviewLike
                {
                    Id = Guid.NewGuid(),
                    ReviewId = reviewId,
                    UserId = userId,
                    CreatedAt = timeProvider.GetUtcNow()
                };

                try
                {
                    await context.ReviewLikes.AddAsync(likeRow, ct);
                    await context.SaveChangesAsync(ct);
                }
                catch (DbUpdateException ex) when (
                    ex.IsUniqueViolationOn(DbExceptionExtensions.ReviewLikeReviewUserIndexName))
                {
                    // A concurrent request already stored the like; PUT is idempotent.
                    context.ChangeTracker.Clear();
                }
                catch (DbUpdateException ex) when (ex.InnerException is PostgresException { SqlState: "23503" })
                {
                    context.ChangeTracker.Clear();

                    var stillExists = await context.Reviews
                        .AsNoTracking()
                        .AnyAsync(review => review.Id == reviewId, ct);

                    return stillExists ? CatalogErrors.Review.FailedToSetLike : CatalogErrors.Review.NotFound;
                }
                catch (DbUpdateException ex)
                {
                    logger.LogError(ex, "Failed to like review {ReviewId} for user {UserId}", reviewId, userId);
                    context.ChangeTracker.Clear();
                    return CatalogErrors.Review.FailedToSetLike;
                }
            }
        }
        else
        {
            await context.ReviewLikes
                .Where(row => row.ReviewId == reviewId && row.UserId == userId)
                .ExecuteDeleteAsync(ct);

            var stillExists = await context.Reviews
                .AsNoTracking()
                .AnyAsync(review => review.Id == reviewId, ct);

            if (!stillExists)
            {
                return CatalogErrors.Review.NotFound;
            }
        }

        var likesCount = await context.ReviewLikes.CountAsync(row => row.ReviewId == reviewId, ct);
        return new ReviewLikeResponse(likesCount, like);
    }

    private async Task<ErrorOr<ReviewResponse>> BuildSingleAsync(
        Guid reviewId, Guid viewerUserId, CancellationToken ct)
    {
        var row = await LoadRowAsync(reviewId, ct);
        if (row is null)
        {
            return CatalogErrors.Review.NotFound;
        }

        var responses = await BuildResponsesAsync([row], viewerUserId, ct);
        return responses[0];
    }

    private Task<ReviewRow?> LoadRowAsync(Guid reviewId, CancellationToken ct) =>
        context.Reviews
            .AsNoTracking()
            .Where(review => review.Id == reviewId)
            .Join(
                context.Books.AsNoTracking(),
                review => review.BookId,
                book => book.Id,
                (review, book) => new ReviewRow
                {
                    Id = review.Id,
                    UserId = review.UserId,
                    BookId = review.BookId,
                    AuthorName = review.AuthorName,
                    Content = review.Content,
                    Rating = review.Rating,
                    CreatedAt = review.CreatedAt,
                    UpdatedAt = review.UpdatedAt,
                    BookTitle = book.Title,
                    CoverFileId = book.CoverFileId
                })
            .SingleOrDefaultAsync(ct);

    private async Task<ErrorOr<Guid[]>> ResolveQuoteIdsAsync(
        Guid bookId, IReadOnlyList<Guid>? quoteNoteIds, Guid userId, CancellationToken ct)
    {
        var ids = (quoteNoteIds ?? []).Distinct().ToArray();
        if (ids.Length == 0)
        {
            return Array.Empty<Guid>();
        }

        var notes = await context.BookNotes
            .AsNoTracking()
            .Where(note => ids.Contains(note.Id) &&
                           note.UserId == userId &&
                           note.BookId == bookId &&
                           note.Quote != null)
            .Select(note => new { note.Id, note.Quote })
            .ToListAsync(ct);

        if (notes.Count != ids.Length || notes.Any(note => string.IsNullOrWhiteSpace(note.Quote)))
        {
            return CatalogErrors.Review.InvalidQuotes;
        }

        return notes.Select(note => note.Id).ToArray();
    }

    private async Task<List<ReviewResponse>> BuildResponsesAsync(
        IReadOnlyList<ReviewRow> rows, Guid viewerUserId, CancellationToken ct)
    {
        if (rows.Count == 0)
        {
            return [];
        }

        var reviewIds = rows.Select(row => row.Id).ToList();

        var quoteRows = await context.ReviewQuotes
            .AsNoTracking()
            .Where(quote => reviewIds.Contains(quote.ReviewId))
            .Join(
                context.BookNotes.AsNoTracking(),
                quote => quote.BookNoteId,
                note => note.Id,
                (quote, note) => new { quote.ReviewId, quote.BookNoteId, note.Quote })
            .Where(row => row.Quote != null)
            .OrderBy(row => row.ReviewId)
            .ThenBy(row => row.BookNoteId)
            .ToListAsync(ct);

        var quotesByReview = quoteRows
            .GroupBy(row => row.ReviewId)
            .ToDictionary(group => group.Key, group => group.ToList());

        var likeRows = await context.ReviewLikes
            .AsNoTracking()
            .Where(like => reviewIds.Contains(like.ReviewId))
            .Select(like => new { like.ReviewId, like.UserId })
            .ToListAsync(ct);

        var likesByReview = likeRows
            .GroupBy(like => like.ReviewId)
            .ToDictionary(group => group.Key, group => group.Select(like => like.UserId).ToList());

        var coverFileIds = rows
            .Where(row => row.CoverFileId.HasValue)
            .Select(row => row.CoverFileId!.Value)
            .Distinct()
            .ToList();

        var coverUrls = new Dictionary<Guid, string>();

        if (coverFileIds.Count > 0)
        {
            try
            {
                var urls = await filesClient.GetPresignedUrlsAsync(coverFileIds, ct);

                foreach (var (fileId, result) in urls)
                {
                    coverUrls[fileId] = result.Url;
                }
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                throw;
            }
            catch (Exception ex)
            {
                logger.LogWarning(ex, "Failed to generate cover URLs for {Count} reviews",
                    coverFileIds.Count);
            }
        }

        return rows.Select(row =>
        {
            var isMine = row.UserId == viewerUserId;
            quotesByReview.TryGetValue(row.Id, out var reviewQuotes);
            reviewQuotes ??= [];
            likesByReview.TryGetValue(row.Id, out var likes);
            likes ??= [];

            var quotes = reviewQuotes.Select(quote => quote.Quote!).ToList();
            var quoteNoteIds = isMine
                ? reviewQuotes.Select(quote => quote.BookNoteId).ToList()
                : new List<Guid>();

            var coverUrl = row.CoverFileId.HasValue && coverUrls.TryGetValue(row.CoverFileId.Value, out var url)
                ? url
                : null;

            return new ReviewResponse(
                row.Id,
                isMine ? row.BookId : null,
                row.BookTitle,
                coverUrl,
                row.AuthorName,
                row.Content,
                row.Rating,
                quotes,
                quoteNoteIds,
                likes.Count,
                likes.Contains(viewerUserId),
                isMine,
                row.CreatedAt,
                row.UpdatedAt);
        }).ToList();
    }

    private sealed class ReviewRow
    {
        public Guid Id { get; init; }
        public Guid UserId { get; init; }
        public Guid BookId { get; init; }
        public string AuthorName { get; init; } = string.Empty;
        public string Content { get; init; } = string.Empty;
        public decimal Rating { get; init; }
        public DateTimeOffset CreatedAt { get; init; }
        public DateTimeOffset UpdatedAt { get; init; }
        public string BookTitle { get; init; } = string.Empty;
        public Guid? CoverFileId { get; init; }
    }
}
