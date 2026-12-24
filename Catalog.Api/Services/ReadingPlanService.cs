using Catalog.Api.Contracts;
using Catalog.Api.Database;
using Catalog.Api.Database.Entities;
using Catalog.Api.Errors;
using Catalog.Api.Services.ReadingPlans;
using ErrorOr;
using Microsoft.EntityFrameworkCore;
using Shared.Clients;

namespace Catalog.Api.Services;

public interface IReadingPlanService
{
    Task<ErrorOr<ReadingPlanPreviewResponse>> PreviewAsync(
        Guid bookId, ReadingPlanRequest request, Guid userId, CancellationToken ct = default);

    Task<ErrorOr<ReadingPlanResponse>> PutAsync(
        Guid bookId, ReadingPlanRequest request, Guid userId, CancellationToken ct = default);

    Task<ErrorOr<ReadingPlanLookup>> GetAsync(
        Guid bookId, Guid userId, CancellationToken ct = default);

    Task<ErrorOr<ReadingPlanResponse>> RecalculateAsync(
        Guid bookId, Guid userId, CancellationToken ct = default);

    Task<ErrorOr<Success>> DeleteAsync(
        Guid bookId, Guid userId, CancellationToken ct = default);

    Task<ErrorOr<TodayReadingPlansResponse>> GetTodayAsync(
        Guid userId, CancellationToken ct = default);
}

public sealed class ReadingPlanService(
    CatalogDbContext context,
    IReadingVolumeService readingVolumeService,
    IFilesClient filesClient,
    TimeProvider timeProvider,
    ILogger<ReadingPlanService> logger) : IReadingPlanService
{
    public async Task<ErrorOr<ReadingPlanPreviewResponse>> PreviewAsync(
        Guid bookId, ReadingPlanRequest request, Guid userId, CancellationToken ct = default)
    {
        if (!TryResolveTimeZone(request.TimeZone, out var timeZone))
        {
            return Unprocessable("ReadingPlan.InvalidTimeZone", "A valid IANA time zone is required.");
        }

        var volumeResult = await readingVolumeService.EnsureReadyAsync(bookId, userId, ct);
        if (volumeResult.IsError)
        {
            return volumeResult.Errors;
        }

        var volume = volumeResult.Value;
        if (volume.WordCount <= 0)
        {
            return Unprocessable("BookVolumeUnavailable", "Book volume is unavailable.");
        }

        var progress = await LoadProgressAsync(bookId, userId, ct);
        var (percent, isFinishedStatus) = progress;
        var (readWords, remainingWords, isFinishedBook) =
            ReadingPlanScheduler.CalculateProgress(volume.WordCount, percent, isFinishedStatus);

        if (isFinishedBook || remainingWords <= 0)
        {
            return BookFinished();
        }

        var today = GetToday(timeZone);
        var input = BuildInput(
            volume.WordCount, volume.WordCountIsEstimated, percent, isFinishedBook,
            request, today, isUpdate: false, existingStartDate: null);

        var computationResult = ReadingPlanScheduler.Compute(input);
        if (computationResult.IsError)
        {
            return ToUnprocessable(computationResult.FirstError);
        }

        var computation = computationResult.Value;

        return new ReadingPlanPreviewResponse
        {
            Feasible = computation.Feasible,
            Reason = computation.Reason,
            FinishDate = computation.FinishDate,
            ProjectedFinishDate = computation.ProjectedFinishDate,
            Days = computation.Days.Select(day => new ReadingPlanPreviewDayResponse
            {
                Date = day.Date,
                PlannedMinutes = day.PlannedMinutes,
                PlannedWords = day.PlannedWords,
                StartWord = day.StartWord,
                EndWord = day.EndWord,
                FromPercent = day.FromPercent,
                ToPercent = day.ToPercent,
                Status = day.Status
            }).ToList(),
            TotalMinutes = computation.TotalMinutes,
            TotalWords = computation.TotalWords,
            ShortfallMinutes = computation.ShortfallMinutes,
            SuggestedExtraMinutesPerDay = computation.SuggestedExtraMinutesPerDay,
            Warnings = computation.Warnings.ToList()
        };
    }

    public async Task<ErrorOr<ReadingPlanResponse>> PutAsync(
        Guid bookId, ReadingPlanRequest request, Guid userId, CancellationToken ct = default)
    {
        if (!TryResolveTimeZone(request.TimeZone, out var requestTimeZone))
        {
            return Unprocessable("ReadingPlan.InvalidTimeZone", "A valid IANA time zone is required.");
        }

        var volumeResult = await readingVolumeService.EnsureReadyAsync(bookId, userId, ct);
        if (volumeResult.IsError)
        {
            return volumeResult.Errors;
        }

        var volume = volumeResult.Value;
        if (volume.WordCount <= 0)
        {
            return Unprocessable("BookVolumeUnavailable", "Book volume is unavailable.");
        }

        var progress = await LoadProgressAsync(bookId, userId, ct);
        var (percent, isFinishedStatus) = progress;
        var (_, remainingWords, isFinishedBook) =
            ReadingPlanScheduler.CalculateProgress(volume.WordCount, percent, isFinishedStatus);

        if (isFinishedBook || remainingWords <= 0)
        {
            return BookFinished();
        }

        try
        {
            var strategy = context.Database.CreateExecutionStrategy();

            return await strategy.ExecuteAsync<ErrorOr<ReadingPlanResponse>>(async () =>
            {
                await using var transaction = await context.Database.BeginTransactionAsync(ct);

                var existing = await context.ReadingPlans
                    .FromSqlInterpolated($"""
                        SELECT * FROM "ReadingPlans"
                        WHERE "UserId" = {userId} AND "BookId" = {bookId} AND "Status" = 'active'
                        FOR UPDATE
                        """)
                    .FirstOrDefaultAsync(ct);

                var planTimeZoneName = existing?.TimeZone ?? request.TimeZone;
                if (!TryResolveTimeZone(planTimeZoneName, out var planTimeZone))
                {
                    return Unprocessable("ReadingPlan.InvalidTimeZone", "Stored plan time zone is invalid.");
                }

                var today = GetToday(planTimeZone);
                var putRequest = FilterStaleOverrides(request, existing, today);
                var input = BuildInput(
                    volume.WordCount, volume.WordCountIsEstimated, percent, isFinishedBook,
                    putRequest, today, isUpdate: existing is not null,
                    existingStartDate: existing?.StartDate);

                var computationResult = ReadingPlanScheduler.Compute(input);
                if (computationResult.IsError)
                {
                    return ToUnprocessable(computationResult.FirstError);
                }

                var computation = computationResult.Value;
                if (!computation.Feasible || computation.FinishDate is null)
                {
                    return Unreachable(computation);
                }

                var now = timeProvider.GetUtcNow();
                var plan = existing ?? new ReadingPlan
                {
                    Id = Guid.NewGuid(),
                    UserId = userId,
                    BookId = bookId,
                    Status = ReadingPlanStatuses.Active,
                    TimeZone = planTimeZoneName,
                    CreatedAt = now
                };

                if (existing is not null)
                {
                    await context.ReadingPlanDays
                        .Where(day => day.PlanId == existing.Id && day.Date >= today)
                        .ExecuteDeleteAsync(ct);
                }

                plan.StartDate = putRequest.StartDate;
                plan.Deadline = putRequest.Deadline;
                plan.FinishDate = computation.FinishDate.Value;
                plan.WordsPerMinute = putRequest.WordsPerMinute;
                plan.MinutesByWeekday = [.. putRequest.MinutesByWeekday];
                plan.DateOverrides = computation.NormalizedOverrides
                    .Select(item => new DateOverrideEntity { Date = item.Date, Minutes = item.Minutes })
                    .ToList();
                plan.WordCount = volume.WordCount;
                plan.WordCountIsEstimated = volume.WordCountIsEstimated;
                plan.UpdatedAt = now;
                plan.Status = ReadingPlanStatuses.Active;
                plan.CompletedAt = null;

                if (existing is null)
                {
                    await context.ReadingPlans.AddAsync(plan, ct);
                }

                var newDays = computation.Days.Select(day => ToEntity(day, plan.Id)).ToList();
                await context.ReadingPlanDays.AddRangeAsync(newDays, ct);
                await context.SaveChangesAsync(ct);
                await transaction.CommitAsync(ct);

                var days = await context.ReadingPlanDays.AsNoTracking()
                    .Where(day => day.PlanId == plan.Id)
                    .OrderBy(day => day.Date)
                    .ToListAsync(ct);

                return BuildResponse(plan, days, percent, isFinishedBook, today);
            });
        }
        catch (DbUpdateException ex) when (
            ex.IsUniqueViolationOn(DbExceptionExtensions.ReadingPlanActiveIndexName) ||
            ex.IsUniqueViolationOn("IX_ReadingPlanDays_PlanId_Date"))
        {
            logger.LogInformation(ex,
                "Concurrent reading plan update conflict for book {BookId} and user {UserId}", bookId, userId);
            return Conflict("PlanConflict", "The reading plan was changed concurrently. Reload and try again.");
        }
        catch (DbUpdateException ex)
        {
            logger.LogError(ex, "Failed to save reading plan for book {BookId} and user {UserId}", bookId, userId);
            return Error.Failure("ReadingPlan.FailedToSave", "Failed to save reading plan.");
        }
    }

    public async Task<ErrorOr<ReadingPlanLookup>> GetAsync(
        Guid bookId, Guid userId, CancellationToken ct = default)
    {
        var ownsBook = await context.Books
            .AsNoTracking()
            .AnyAsync(x => x.Id == bookId && x.UserId == userId, ct);

        if (!ownsBook)
        {
            return CatalogErrors.Book.NotFound;
        }

        var plan = await context.ReadingPlans
            .Include(x => x.Days)
            .FirstOrDefaultAsync(x =>
                x.BookId == bookId && x.UserId == userId && x.Status == ReadingPlanStatuses.Active, ct);

        if (plan is null)
        {
            return new ReadingPlanLookup(null);
        }

        if (!TryResolveTimeZone(plan.TimeZone, out var timeZone))
        {
            return Unprocessable("ReadingPlan.InvalidTimeZone", "Stored plan time zone is invalid.");
        }

        var progress = await LoadProgressAsync(bookId, userId, ct);
        var (percent, isFinishedStatus) = progress;
        var (readWords, remainingWords, isFinishedBook) =
            ReadingPlanScheduler.CalculateProgress(plan.WordCount, percent, isFinishedStatus);

        if (isFinishedBook || remainingWords <= 0)
        {
            plan.Status = ReadingPlanStatuses.Completed;
            plan.CompletedAt = timeProvider.GetUtcNow();
            plan.UpdatedAt = plan.CompletedAt.Value;
            await context.SaveChangesAsync(ct);
            return new ReadingPlanLookup(null);
        }

        var today = GetToday(timeZone);
        return new ReadingPlanLookup(BuildResponse(plan, plan.Days.ToList(), percent, isFinishedBook, today));
    }

    public async Task<ErrorOr<ReadingPlanResponse>> RecalculateAsync(
        Guid bookId, Guid userId, CancellationToken ct = default)
    {
        var plan = await context.ReadingPlans
            .Include(x => x.Days)
            .FirstOrDefaultAsync(x =>
                x.BookId == bookId && x.UserId == userId && x.Status == ReadingPlanStatuses.Active, ct);

        if (plan is null)
        {
            var ownsBook = await context.Books.AsNoTracking()
                .AnyAsync(x => x.Id == bookId && x.UserId == userId, ct);
            return ownsBook
                ? Error.NotFound("ReadingPlan.NotFound", "Reading plan not found.")
                : CatalogErrors.Book.NotFound;
        }

        if (!TryResolveTimeZone(plan.TimeZone, out var timeZone))
        {
            return Unprocessable("ReadingPlan.InvalidTimeZone", "Stored plan time zone is invalid.");
        }

        var progress = await LoadProgressAsync(bookId, userId, ct);
        var (percent, isFinishedStatus) = progress;
        var (readWords, remainingWords, isFinishedBook) =
            ReadingPlanScheduler.CalculateProgress(plan.WordCount, percent, isFinishedStatus);

        if (isFinishedBook || remainingWords <= 0)
        {
            plan.Status = ReadingPlanStatuses.Completed;
            plan.CompletedAt = timeProvider.GetUtcNow();
            plan.UpdatedAt = plan.CompletedAt.Value;
            await context.SaveChangesAsync(ct);
            return BookFinished();
        }

        var today = GetToday(timeZone);
        var planningFrom = plan.StartDate > today ? plan.StartDate : today;
        var horizonEnd = planningFrom.AddDays(ReadingPlanScheduler.HorizonDays - 1);

        if (plan.Deadline is { } deadline && (deadline < planningFrom || deadline > horizonEnd))
        {
            return Unprocessable("ReadingPlan.InvalidDeadline", "Deadline is outside the planning horizon.");
        }

        var overrides = plan.DateOverrides
            .Where(item => item.Date >= today &&
                           item.Date >= planningFrom &&
                           item.Date <= horizonEnd &&
                           (plan.Deadline is null || item.Date <= plan.Deadline.Value))
            .Select(item => new DateOverride(item.Date, item.Minutes))
            .ToList();

        var request = new ReadingPlanRequest
        {
            StartDate = plan.StartDate,
            TimeZone = plan.TimeZone,
            Deadline = plan.Deadline,
            MinutesByWeekday = plan.MinutesByWeekday,
            DateOverrides = overrides
                .Select(item => new DateOverrideRequest { Date = item.Date, Minutes = item.Minutes })
                .ToArray(),
            WordsPerMinute = plan.WordsPerMinute
        };

        var input = BuildInput(
            plan.WordCount, plan.WordCountIsEstimated, percent, false,
            request, today, isUpdate: true, existingStartDate: plan.StartDate);

        var computationResult = ReadingPlanScheduler.Compute(input);
        if (computationResult.IsError)
        {
            return ToUnprocessable(computationResult.FirstError);
        }

        var computation = computationResult.Value;
        if (!computation.Feasible || computation.FinishDate is null)
        {
            return Unreachable(computation);
        }

        try
        {
            var strategy = context.Database.CreateExecutionStrategy();

            return await strategy.ExecuteAsync<ErrorOr<ReadingPlanResponse>>(async () =>
            {
                await using var transaction = await context.Database.BeginTransactionAsync(ct);

                await context.ReadingPlanDays
                    .Where(day => day.PlanId == plan.Id && day.Date >= today)
                    .ExecuteDeleteAsync(ct);

                var newDays = computation.Days.Select(day => ToEntity(day, plan.Id)).ToList();
                await context.ReadingPlanDays.AddRangeAsync(newDays, ct);

                plan.FinishDate = computation.FinishDate.Value;
                plan.DateOverrides = computation.NormalizedOverrides
                    .Select(item => new DateOverrideEntity { Date = item.Date, Minutes = item.Minutes })
                    .ToList();
                plan.UpdatedAt = timeProvider.GetUtcNow();

                await context.SaveChangesAsync(ct);
                await transaction.CommitAsync(ct);

                var days = await context.ReadingPlanDays.AsNoTracking()
                    .Where(day => day.PlanId == plan.Id)
                    .OrderBy(day => day.Date)
                    .ToListAsync(ct);

                return BuildResponse(plan, days, percent, false, today);
            });
        }
        catch (DbUpdateException ex)
        {
            logger.LogError(ex, "Failed to recalculate reading plan for book {BookId}", bookId);
            return Error.Failure("ReadingPlan.FailedToSave", "Failed to save reading plan.");
        }
    }

    public async Task<ErrorOr<TodayReadingPlansResponse>> GetTodayAsync(
        Guid userId, CancellationToken ct = default)
    {
        var plans = await context.ReadingPlans
            .Where(p => p.UserId == userId && p.Status == ReadingPlanStatuses.Active)
            .ToListAsync(ct);

        if (plans.Count == 0)
        {
            return new TodayReadingPlansResponse();
        }

        var todayByPlan = new Dictionary<Guid, DateOnly>(plans.Count);

        foreach (var plan in plans)
        {
            if (!TryResolveTimeZone(plan.TimeZone, out var timeZone))
            {
                return Unprocessable("ReadingPlan.InvalidTimeZone", "Stored plan time zone is invalid.");
            }

            todayByPlan[plan.Id] = GetToday(timeZone);
        }

        var bookIds = plans.Select(p => p.BookId).Distinct().ToList();

        var books = await context.Books
            .AsNoTracking()
            .Where(b => b.UserId == userId && bookIds.Contains(b.Id))
            .Select(b => new
            {
                b.Id,
                b.Title,
                b.CoverFileId,
                Authors = b.Authors.Select(a => a.FullName).ToList()
            })
            .ToListAsync(ct);

        var bookById = books.ToDictionary(b => b.Id);

        var progressByBook = await context.ReadingProgresses
            .AsNoTracking()
            .Where(p => p.UserId == userId && bookIds.Contains(p.BookId))
            .Select(p => new { p.BookId, p.Percent, p.Status })
            .ToListAsync(ct);

        var progressLookup = progressByBook.ToDictionary(p => p.BookId);

        var now = timeProvider.GetUtcNow();
        var closedAny = false;
        var activePlans = new List<(ReadingPlan Plan, DateOnly Today, int ReadWords)>();

        foreach (var plan in plans)
        {
            if (!bookById.ContainsKey(plan.BookId))
            {
                continue;
            }

            progressLookup.TryGetValue(plan.BookId, out var progress);
            var percent = progress?.Percent ?? 0m;
            var isFinishedStatus = progress?.Status == "finished";

            var (readWords, remainingWords, isFinishedBook) =
                ReadingPlanScheduler.CalculateProgress(plan.WordCount, percent, isFinishedStatus);

            if (isFinishedBook || remainingWords <= 0)
            {
                plan.Status = ReadingPlanStatuses.Completed;
                plan.CompletedAt = now;
                plan.UpdatedAt = now;
                closedAny = true;
                continue;
            }

            activePlans.Add((plan, todayByPlan[plan.Id], readWords));
        }

        if (closedAny)
        {
            await context.SaveChangesAsync(ct);
        }

        if (activePlans.Count == 0)
        {
            return new TodayReadingPlansResponse();
        }

        var planIds = activePlans.Select(x => x.Plan.Id).Distinct().ToList();
        var candidateDates = activePlans.Select(x => x.Today).Distinct().ToList();

        var days = await context.ReadingPlanDays
            .AsNoTracking()
            .Where(d => planIds.Contains(d.PlanId) && candidateDates.Contains(d.Date))
            .ToListAsync(ct);

        var daysByKey = days.ToDictionary(d => (d.PlanId, d.Date));

        var coverFileIds = activePlans
            .Select(x => bookById[x.Plan.BookId].CoverFileId)
            .Where(id => id.HasValue)
            .Select(id => id!.Value)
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
                logger.LogWarning(ex, "Failed to generate cover URLs for {Count} today-reading-plan books",
                    coverFileIds.Count);
            }
        }

        var items = new List<TodayReadingPlanItemResponse>(activePlans.Count);

        foreach (var (plan, today, readWords) in activePlans)
        {
            var book = bookById[plan.BookId];
            daysByKey.TryGetValue((plan.Id, today), out var todayDay);

            var (todayGoalWords, todayRemainingWords) =
                ComputeTodayGoal(todayDay, readWords, plan.WordCount);

            items.Add(new TodayReadingPlanItemResponse
            {
                PlanId = plan.Id,
                BookId = plan.BookId,
                Title = book.Title,
                Authors = book.Authors,
                CoverUrl = book.CoverFileId.HasValue &&
                           coverUrls.TryGetValue(book.CoverFileId.Value, out var coverUrl)
                    ? coverUrl
                    : null,
                Today = today,
                TimeZone = plan.TimeZone,
                StartDate = plan.StartDate,
                FinishDate = plan.FinishDate,
                Deadline = plan.Deadline,
                WordsPerMinute = plan.WordsPerMinute,
                TodayGoalWords = todayGoalWords,
                TodayRemainingWords = todayRemainingWords,
                TodayGoalMinutes = todayDay?.PlannedMinutes ?? 0,
                TodayRemainingMinutes = CeilDiv(todayRemainingWords, plan.WordsPerMinute)
            });
        }

        var ordered = items
            .OrderBy(i => i.FinishDate)
            .ThenBy(i => i.Title, StringComparer.Ordinal)
            .ThenBy(i => i.BookId)
            .ToList();

        return new TodayReadingPlansResponse
        {
            TodayGoalWords = ordered.Sum(i => i.TodayGoalWords),
            TodayRemainingWords = ordered.Sum(i => i.TodayRemainingWords),
            TodayGoalMinutes = ordered.Sum(i => i.TodayGoalMinutes),
            TodayRemainingMinutes = ordered.Sum(i => i.TodayRemainingMinutes),
            Items = ordered
        };
    }

    private static int CeilDiv(int value, int divisor)
        => value <= 0 ? 0 : (value - 1) / Math.Max(1, divisor) + 1;

    private static (int GoalWords, int RemainingWords) ComputeTodayGoal(
        ReadingPlanDay? todayDay, int readWords, int wordCount)
    {
        if (todayDay is null)
        {
            return (0, 0);
        }

        return (todayDay.PlannedWords, Math.Max(0, todayDay.EndWord - Math.Min(readWords, wordCount)));
    }

    public async Task<ErrorOr<Success>> DeleteAsync(
        Guid bookId, Guid userId, CancellationToken ct = default)
    {
        var ownsBook = await context.Books.AsNoTracking()
            .AnyAsync(x => x.Id == bookId && x.UserId == userId, ct);

        if (!ownsBook)
        {
            return CatalogErrors.Book.NotFound;
        }

        await context.ReadingPlans
            .Where(x => x.BookId == bookId && x.UserId == userId && x.Status == ReadingPlanStatuses.Active)
            .ExecuteDeleteAsync(ct);

        return Result.Success;
    }

    private async Task<(decimal Percent, bool IsFinished)> LoadProgressAsync(
        Guid bookId, Guid userId, CancellationToken ct)
    {
        var progress = await context.ReadingProgresses
            .AsNoTracking()
            .Where(x => x.BookId == bookId && x.UserId == userId)
            .Select(x => new { x.Percent, x.Status })
            .FirstOrDefaultAsync(ct);

        return progress is null
            ? (0m, false)
            : (progress.Percent, progress.Status == "finished");
    }

    private static ReadingPlanRequest FilterStaleOverrides(
        ReadingPlanRequest request, ReadingPlan? existing, DateOnly today)
    {
        if (existing is null || request.DateOverrides.Length == 0)
        {
            return request;
        }

        var planningFrom = request.StartDate > today ? request.StartDate : today;
        var horizonEnd = planningFrom.AddDays(ReadingPlanScheduler.HorizonDays - 1);
        var existingDates = existing.DateOverrides.Select(item => item.Date).ToHashSet();

        var filtered = request.DateOverrides
            .Where(item => item.Date < today ||
                           InWindow(item.Date) ||
                           !existingDates.Contains(item.Date))
            .ToArray();

        bool InWindow(DateOnly date) =>
            date >= planningFrom &&
            date <= horizonEnd &&
            (request.Deadline is null || date <= request.Deadline.Value);

        if (filtered.Length == request.DateOverrides.Length)
        {
            return request;
        }

        return new ReadingPlanRequest
        {
            StartDate = request.StartDate,
            TimeZone = request.TimeZone,
            Deadline = request.Deadline,
            MinutesByWeekday = request.MinutesByWeekday,
            DateOverrides = filtered,
            WordsPerMinute = request.WordsPerMinute
        };
    }

    private static ReadingPlanScheduleInput BuildInput(
        int wordCount,
        bool wordCountIsEstimated,
        decimal percent,
        bool isFinishedBook,
        ReadingPlanRequest request,
        DateOnly today,
        bool isUpdate,
        DateOnly? existingStartDate)
    {
        return new ReadingPlanScheduleInput(
            wordCount,
            wordCountIsEstimated,
            percent,
            isFinishedBook,
            request.WordsPerMinute,
            request.StartDate,
            request.Deadline,
            request.MinutesByWeekday,
            request.DateOverrides.Select(item => new DateOverride(item.Date, item.Minutes)).ToList(),
            today,
            isUpdate,
            existingStartDate);
    }

    private static ReadingPlanDay ToEntity(PlannedDay day, Guid planId) => new()
    {
        Id = Guid.NewGuid(),
        PlanId = planId,
        Date = day.Date,
        PlannedMinutes = day.PlannedMinutes,
        PlannedWords = day.PlannedWords,
        StartWord = day.StartWord,
        EndWord = day.EndWord
    };

    private static ReadingPlanResponse BuildResponse(
        ReadingPlan plan,
        IReadOnlyList<ReadingPlanDay> days,
        decimal currentPercent,
        bool isFinishedBook,
        DateOnly today)
    {
        var (readWords, _, _) = ReadingPlanScheduler.CalculateProgress(
            plan.WordCount, currentPercent, isFinishedBook);

        var orderedDays = days.OrderBy(day => day.Date).ToList();
        var todayDay = orderedDays.FirstOrDefault(day => day.Date == today);
        var (todayGoalWords, todayRemaining) = ComputeTodayGoal(todayDay, readWords, plan.WordCount);

        return new ReadingPlanResponse
        {
            Id = plan.Id,
            BookId = plan.BookId,
            Status = plan.Status,
            StartDate = plan.StartDate,
            Deadline = plan.Deadline,
            FinishDate = plan.FinishDate,
            TimeZone = plan.TimeZone,
            WordsPerMinute = plan.WordsPerMinute,
            MinutesByWeekday = [.. plan.MinutesByWeekday],
            DateOverrides = plan.DateOverrides
                .OrderBy(item => item.Date)
                .Select(item => new DateOverrideRequest { Date = item.Date, Minutes = item.Minutes })
                .ToArray(),
            WordCount = plan.WordCount,
            WordCountIsEstimated = plan.WordCountIsEstimated,
            CurrentPercent = currentPercent,
            ReadWords = readWords,
            Today = today,
            TodayGoalWords = todayGoalWords,
            TodayRemainingWords = todayRemaining,
            Days = orderedDays.Select(day => new ReadingPlanDayResponse
            {
                Date = day.Date,
                PlannedMinutes = day.PlannedMinutes,
                PlannedWords = day.PlannedWords,
                StartWord = day.StartWord,
                EndWord = day.EndWord,
                FromPercent = ReadingPlanScheduler.RoundPercent(day.StartWord, plan.WordCount),
                ToPercent = ReadingPlanScheduler.RoundPercent(day.EndWord, plan.WordCount),
                Status = ReadingPlanScheduler.GetDayStatus(
                    day.Date, day.EndWord, isFinishedBook, readWords, today),
                RemainingWords = day.Date == today ? todayRemaining : null
            }).ToList(),
            CreatedAt = plan.CreatedAt,
            UpdatedAt = plan.UpdatedAt,
            CompletedAt = plan.CompletedAt
        };
    }

    private static bool TryResolveTimeZone(string? id, out TimeZoneInfo timeZone)
    {
        timeZone = TimeZoneInfo.Utc;

        if (string.IsNullOrWhiteSpace(id))
        {
            return false;
        }

        try
        {
            timeZone = TimeZoneInfo.FindSystemTimeZoneById(id);
            return true;
        }
        catch (TimeZoneNotFoundException)
        {
            return false;
        }
        catch (InvalidTimeZoneException)
        {
            return false;
        }
    }

    private DateOnly GetToday(TimeZoneInfo timeZone)
        => DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(timeProvider.GetUtcNow(), timeZone).DateTime);

    private static Error Unprocessable(string code, string description,
        Dictionary<string, object>? metadata = null)
    {
        metadata ??= [];
        metadata["httpStatus"] = 422;
        return Error.Validation(code, description, metadata);
    }

    private static Error Conflict(string code, string description)
        => Error.Conflict(code, description, new Dictionary<string, object> { ["httpStatus"] = 409 });

    private static Error BookFinished()
        => Conflict("BookFinished", "The book is already finished.");

    private static Error ToUnprocessable(Error error)
        => Error.Validation(
            error.Code,
            error.Description,
            new Dictionary<string, object> { ["httpStatus"] = 422 });

    private static Error Unreachable(ReadingPlanComputation computation)
    {
        var code = computation.Reason == "deadline"
            ? "ReadingPlan.DeadlineUnreachable"
            : "ReadingPlan.HorizonUnreachable";
        var metadata = new Dictionary<string, object> { ["httpStatus"] = 422 };

        if (computation.ShortfallMinutes is { } shortfall)
        {
            metadata["shortfallMinutes"] = shortfall;
        }

        if (computation.SuggestedExtraMinutesPerDay is { } suggested)
        {
            metadata["suggestedExtraMinutesPerDay"] = suggested;
        }

        return Error.Validation(code, "The reading plan cannot be completed within the selected window.", metadata);
    }
}
