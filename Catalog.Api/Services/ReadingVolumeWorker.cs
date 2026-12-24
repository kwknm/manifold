using Catalog.Api.Database;
using Catalog.Api.Options;
using Catalog.Api.Services.ReadingPlans;
using Grpc.Core;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Shared.Clients;

namespace Catalog.Api.Services;

public sealed class ReadingVolumeWorker(
    IServiceScopeFactory scopeFactory,
    IOptions<ReadingVolumeOptions> options,
    ILogger<ReadingVolumeWorker> logger) : BackgroundService, IReadingVolumeWorker
{
    private readonly SemaphoreSlim _wake = new(0, 1);
    private readonly SemaphoreSlim _slots = new(Math.Max(1, options.Value.MaxConcurrent));

    public void Wake()
    {
        try
        {
            if (_wake.CurrentCount == 0)
            {
                _wake.Release();
            }
        }
        catch (SemaphoreFullException)
        {
            // Already signalled.
        }
    }

    protected override Task ExecuteAsync(CancellationToken stoppingToken)
    {
        // Run on the thread pool: host startup in tests can carry a synchronization
        // context, and a long-lived background loop must never depend on it.
        return Task.Run(() => RunAsync(stoppingToken), CancellationToken.None);
    }

    private async Task RunAsync(CancellationToken stoppingToken)
    {
        SynchronizationContext.SetSynchronizationContext(null);
        await ResetRunningAtStartupAsync(stoppingToken).ConfigureAwait(false);

        var tasks = new List<Task>();

        while (!stoppingToken.IsCancellationRequested)
        {
            await ResetExpiredLeasesAsync(stoppingToken).ConfigureAwait(false);

            var claimedAny = false;

            while (!stoppingToken.IsCancellationRequested && _slots.Wait(0))
            {
                var claim = await TryClaimAsync(stoppingToken).ConfigureAwait(false);
                if (claim is null)
                {
                    _slots.Release();
                    break;
                }

                claimedAny = true;
                tasks.Add(ProcessWithSlotAsync(claim.Value, stoppingToken));
            }

            if (!claimedAny)
            {
                try
                {
                    await _wake.WaitAsync(TimeSpan.FromSeconds(2), stoppingToken).ConfigureAwait(false);
                }
                catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
                {
                    break;
                }
            }
        }

        if (tasks.Count > 0)
        {
            try
            {
                await Task.WhenAll(tasks).ConfigureAwait(false);
            }
            catch (OperationCanceledException)
            {
                // Host shutdown.
            }
        }
    }

    private async Task ProcessWithSlotAsync(ClaimedBook claimed, CancellationToken stoppingToken)
    {
        try
        {
            await ProcessAsync(claimed, stoppingToken).ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            logger.LogError(ex, "Reading volume worker failed for book {BookId}", claimed.BookId);
        }
        finally
        {
            _slots.Release();
            Wake();
        }
    }

    private async Task ResetRunningAtStartupAsync(CancellationToken ct)
    {
        try
        {
            using var scope = scopeFactory.CreateScope();
            var context = scope.ServiceProvider.GetRequiredService<CatalogDbContext>();

            await context.Books
                .Where(x => x.WordCountStatus == WordCountStatuses.Running)
                .ExecuteUpdateAsync(setters => setters
                    .SetProperty(x => x.WordCountStatus, WordCountStatuses.Pending)
                    .SetProperty(x => x.WordCountLeaseUntil, (DateTimeOffset?)null), ct)
                .ConfigureAwait(false);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Failed to reset stale reading volume jobs at startup");
        }
    }

    private async Task ResetExpiredLeasesAsync(CancellationToken ct)
    {
        try
        {
            using var scope = scopeFactory.CreateScope();
            var context = scope.ServiceProvider.GetRequiredService<CatalogDbContext>();
            var timeProvider = scope.ServiceProvider.GetRequiredService<TimeProvider>();
            var now = timeProvider.GetUtcNow();

            await context.Books
                .Where(x => x.WordCountStatus == WordCountStatuses.Running &&
                            (x.WordCountLeaseUntil == null || x.WordCountLeaseUntil <= now))
                .ExecuteUpdateAsync(setters => setters
                    .SetProperty(x => x.WordCountStatus, WordCountStatuses.Pending)
                    .SetProperty(x => x.WordCountLeaseUntil, (DateTimeOffset?)null), ct)
                .ConfigureAwait(false);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Failed to reset expired reading volume leases");
        }
    }

    private async Task<ClaimedBook?> TryClaimAsync(CancellationToken ct)
    {
        try
        {
            using var scope = scopeFactory.CreateScope();
            var context = scope.ServiceProvider.GetRequiredService<CatalogDbContext>();
            var timeProvider = scope.ServiceProvider.GetRequiredService<TimeProvider>();
            var volumeOptions = scope.ServiceProvider
                .GetRequiredService<IOptions<ReadingVolumeOptions>>().Value;
            var timeoutSeconds = Math.Clamp(volumeOptions.TimeoutSeconds, 10, 600);
            var now = timeProvider.GetUtcNow();

            var strategy = context.Database.CreateExecutionStrategy();

            return await strategy.ExecuteAsync<ClaimedBook?>(async () =>
            {
                await using var transaction = await context.Database.BeginTransactionAsync(ct).ConfigureAwait(false);

                var book = await context.Books
                    .FromSqlInterpolated($"""
                        SELECT * FROM "Books"
                        WHERE "WordCountStatus" = 'Pending'
                          AND ("WordCountLeaseUntil" IS NULL OR "WordCountLeaseUntil" <= {now})
                        ORDER BY "Id"
                        LIMIT 1
                        FOR UPDATE SKIP LOCKED
                        """)
                    .FirstOrDefaultAsync(ct).ConfigureAwait(false);

                if (book is null)
                {
                    await transaction.RollbackAsync(ct).ConfigureAwait(false);
                    return null;
                }

                book.WordCountStatus = WordCountStatuses.Running;
                book.WordCountLeaseUntil = now.AddSeconds(timeoutSeconds + 30);
                book.WordCountErrorCode = null;
                book.WordCountRetryAt = null;

                await context.SaveChangesAsync(ct).ConfigureAwait(false);
                await transaction.CommitAsync(ct).ConfigureAwait(false);

                return new ClaimedBook(book.Id, book.FileId, book.WordCountFailureCount);
            }).ConfigureAwait(false);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Failed to claim a reading volume job");
            return null;
        }
    }

    private async Task ProcessAsync(ClaimedBook claimed, CancellationToken stoppingToken)
    {
        using var scope = scopeFactory.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<CatalogDbContext>();
        var metadataClient = scope.ServiceProvider.GetRequiredService<IMetadataClient>();
        var timeProvider = scope.ServiceProvider.GetRequiredService<TimeProvider>();
        var volumeOptions = scope.ServiceProvider.GetRequiredService<IOptions<ReadingVolumeOptions>>().Value;
        var timeoutSeconds = Math.Clamp(volumeOptions.TimeoutSeconds, 10, 600);

        using var timeoutCts = CancellationTokenSource.CreateLinkedTokenSource(stoppingToken);
        timeoutCts.CancelAfter(TimeSpan.FromSeconds(timeoutSeconds));

        try
        {
            var stats = await metadataClient.GetReadingStatsAsync(claimed.FileId, timeoutCts.Token).ConfigureAwait(false);
            var now = timeProvider.GetUtcNow();

            await context.Books
                .Where(x => x.Id == claimed.BookId && x.WordCountStatus == WordCountStatuses.Running)
                .ExecuteUpdateAsync(setters => setters
                    .SetProperty(x => x.WordCount, stats.WordCount)
                    .SetProperty(x => x.WordCountIsEstimated, stats.WordCountIsEstimated)
                    .SetProperty(x => x.WordCountStatus, WordCountStatuses.Ready)
                    .SetProperty(x => x.WordCountAnalyzedAt, now)
                    .SetProperty(x => x.WordCountFailureCount, 0)
                    .SetProperty(x => x.WordCountRetryAt, (DateTimeOffset?)null)
                    .SetProperty(x => x.WordCountLeaseUntil, (DateTimeOffset?)null)
                    .SetProperty(x => x.WordCountErrorCode, (string?)null))
                .ConfigureAwait(false);
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            await ReleaseToPendingAsync(context, claimed.BookId, CancellationToken.None).ConfigureAwait(false);
        }
        catch (OperationCanceledException)
        {
            await MarkFailedAsync(context, claimed, timeProvider, "Timeout").ConfigureAwait(false);
        }
        catch (RpcException ex)
        {
            await MarkFailedAsync(context, claimed, timeProvider, ex.StatusCode.ToString()).ConfigureAwait(false);
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Reading volume job failed for book {BookId}", claimed.BookId);
            await MarkFailedAsync(context, claimed, timeProvider, ex.GetType().Name).ConfigureAwait(false);
        }
    }

    private static async Task ReleaseToPendingAsync(
        CatalogDbContext context, Guid bookId, CancellationToken ct)
    {
        await context.Books
            .Where(x => x.Id == bookId && x.WordCountStatus == WordCountStatuses.Running)
            .ExecuteUpdateAsync(setters => setters
                .SetProperty(x => x.WordCountStatus, WordCountStatuses.Pending)
                .SetProperty(x => x.WordCountLeaseUntil, (DateTimeOffset?)null), ct)
            .ConfigureAwait(false);
    }

    private async Task MarkFailedAsync(
        CatalogDbContext context, ClaimedBook claimed, TimeProvider timeProvider, string errorCode)
    {
        try
        {
            var now = timeProvider.GetUtcNow();
            var code = errorCode.Length <= 64 ? errorCode : errorCode[..64];

            await context.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE "Books"
                SET "WordCountStatus" = 'Failed',
                    "WordCountFailureCount" = "WordCountFailureCount" + 1,
                    "WordCountRetryAt" = {now} + make_interval(secs => LEAST(30 * POWER(2, "WordCountFailureCount"), 3600)),
                    "WordCountLeaseUntil" = NULL,
                    "WordCountErrorCode" = {code}
                WHERE "Id" = {claimed.BookId} AND "WordCountStatus" = 'Running'
                """).ConfigureAwait(false);
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "Failed to record reading volume failure for book {BookId}", claimed.BookId);
        }
    }

    private readonly record struct ClaimedBook(Guid BookId, Guid FileId, int FailureCount);
}
