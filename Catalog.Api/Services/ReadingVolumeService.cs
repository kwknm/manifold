using Catalog.Api.Contracts;
using Catalog.Api.Database;
using Catalog.Api.Database.Entities;
using Catalog.Api.Errors;
using Catalog.Api.Options;
using Catalog.Api.Services.ReadingPlans;
using ErrorOr;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Catalog.Api.Services;

public interface IReadingVolumeService
{
    Task<ErrorOr<ReadingVolumeResponse>> GetReadingVolumeAsync(Guid bookId, Guid userId, CancellationToken ct = default);

    Task<ErrorOr<ReadyReadingVolume>> EnsureReadyAsync(Guid bookId, Guid userId, CancellationToken ct = default);
}

public sealed class ReadingVolumeService(
    CatalogDbContext context,
    IReadingVolumeWorker worker,
    TimeProvider timeProvider,
    IOptions<ReadingVolumeOptions> options) : IReadingVolumeService
{
    private const int PendingRetrySeconds = 2;

    private int TimeoutSeconds => Math.Clamp(options.Value.TimeoutSeconds, 10, 600);

    public async Task<ErrorOr<ReadingVolumeResponse>> GetReadingVolumeAsync(
        Guid bookId, Guid userId, CancellationToken ct = default)
    {
        var book = await context.Books
            .AsNoTracking()
            .Where(x => x.Id == bookId && x.UserId == userId)
            .Select(x => new VolumeState(
                x.WordCountStatus,
                x.WordCount,
                x.WordCountIsEstimated,
                x.WordCountRetryAt))
            .FirstOrDefaultAsync(ct);

        if (book is null)
        {
            return CatalogErrors.Book.NotFound;
        }

        var now = timeProvider.GetUtcNow();

        if (book.Status == WordCountStatuses.Ready)
        {
            return new ReadingVolumeResponse(
                "ready",
                book.WordCount ?? 0,
                book.WordCountIsEstimated,
                null);
        }

        if (book.Status == WordCountStatuses.NotRequested)
        {
            await TransitionToPendingAsync(bookId, userId, WordCountStatuses.NotRequested, null, ct);
            return new ReadingVolumeResponse("pending", null, false, PendingRetrySeconds);
        }

        if (book.Status == WordCountStatuses.Failed)
        {
            if (book.RetryAt is null || now >= book.RetryAt)
            {
                await TransitionToPendingAsync(bookId, userId, WordCountStatuses.Failed, book.RetryAt, ct);
                return new ReadingVolumeResponse("pending", null, false, PendingRetrySeconds);
            }

            var retryAfter = Math.Max(1, (int)Math.Ceiling((book.RetryAt.Value - now).TotalSeconds));
            return new ReadingVolumeResponse("failed", null, false, retryAfter);
        }

        var state = book.Status == WordCountStatuses.Running ? "running" : "pending";
        return new ReadingVolumeResponse(state, null, false, PendingRetrySeconds);
    }

    public async Task<ErrorOr<ReadyReadingVolume>> EnsureReadyAsync(
        Guid bookId, Guid userId, CancellationToken ct = default)
    {
        var book = await context.Books
            .AsNoTracking()
            .Where(x => x.Id == bookId && x.UserId == userId)
            .Select(x => new VolumeState(
                x.WordCountStatus,
                x.WordCount,
                x.WordCountIsEstimated,
                x.WordCountRetryAt))
            .FirstOrDefaultAsync(ct);

        if (book is null)
        {
            return CatalogErrors.Book.NotFound;
        }

        if (book.Status == WordCountStatuses.Ready)
        {
            return new ReadyReadingVolume(book.WordCount ?? 0, book.WordCountIsEstimated);
        }

        var now = timeProvider.GetUtcNow();

        if (book.Status == WordCountStatuses.NotRequested)
        {
            await TransitionToPendingAsync(bookId, userId, WordCountStatuses.NotRequested, null, ct);
            return VolumeConflict("BookVolumePending", "Book volume is still being determined.", PendingRetrySeconds);
        }

        if (book.Status == WordCountStatuses.Failed)
        {
            if (book.RetryAt is null || now >= book.RetryAt)
            {
                await TransitionToPendingAsync(bookId, userId, WordCountStatuses.Failed, book.RetryAt, ct);
                return VolumeConflict("BookVolumePending", "Book volume is being retried.", PendingRetrySeconds);
            }

            var retryAfter = Math.Max(1, (int)Math.Ceiling((book.RetryAt.Value - now).TotalSeconds));
            return VolumeConflict("BookVolumeFailed", "Book volume could not be determined.", retryAfter);
        }

        return VolumeConflict("BookVolumePending", "Book volume is still being determined.", PendingRetrySeconds);
    }

    private async Task TransitionToPendingAsync(Guid bookId, Guid userId, string fromStatus,
        DateTimeOffset? retryAt, CancellationToken ct)
    {
        var now = timeProvider.GetUtcNow();
        var query = context.Books
            .Where(x => x.Id == bookId && x.UserId == userId && x.WordCountStatus == fromStatus);

        if (retryAt is { } retry)
        {
            query = query.Where(x => x.WordCountRetryAt == null || x.WordCountRetryAt <= now);
        }

        var updated = await query.ExecuteUpdateAsync(setters => setters
            .SetProperty(x => x.WordCountStatus, WordCountStatuses.Pending)
            .SetProperty(x => x.WordCountLeaseUntil, (DateTimeOffset?)null)
            .SetProperty(x => x.WordCountErrorCode, (string?)null), ct);

        if (updated > 0)
        {
            worker.Wake();
        }
    }

    private static Error VolumeConflict(string code, string description, int retryAfterSeconds)
        => Error.Conflict(code, description, new Dictionary<string, object>
        {
            ["httpStatus"] = 409,
            ["retryAfterSeconds"] = retryAfterSeconds
        });

    private sealed record VolumeState(
        string Status,
        int? WordCount,
        bool WordCountIsEstimated,
        DateTimeOffset? RetryAt);
}
