using System.Net;
using System.Text.Json;
using Catalog.Api.Database;
using Catalog.Api.Database.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Catalog.Api.Tests.Integration;

[Collection("CatalogIntegration")]
public class TodayReadingPlansIntegrationTests(CatalogApiFactory factory) : CatalogIntegrationTestBase(factory)
{
    private static DateOnly TodayIn(string timeZoneId)
    {
        var timeZone = TimeZoneInfo.FindSystemTimeZoneById(timeZoneId);
        return DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, timeZone));
    }

    private async Task<Guid> SeedPlanAsync(
        Guid userId,
        Guid bookId,
        string status = "active",
        string timeZone = "UTC",
        int wordCount = 1000,
        int wordsPerMinute = 100,
        DateOnly? startDate = null,
        DateOnly? finishDate = null,
        DateOnly? deadline = null)
    {
        using var scope = Factory.Services.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<CatalogDbContext>();
        var now = DateTimeOffset.UtcNow;
        var plan = new ReadingPlan
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            BookId = bookId,
            Status = status,
            StartDate = startDate ?? new DateOnly(2026, 1, 1),
            Deadline = deadline,
            FinishDate = finishDate ?? new DateOnly(2026, 12, 31),
            TimeZone = timeZone,
            WordsPerMinute = wordsPerMinute,
            MinutesByWeekday = [10, 10, 10, 10, 10, 10, 10],
            DateOverrides = [],
            WordCount = wordCount,
            WordCountIsEstimated = false,
            CreatedAt = now,
            UpdatedAt = now,
            CompletedAt = null
        };

        context.ReadingPlans.Add(plan);
        await context.SaveChangesAsync();
        return plan.Id;
    }

    private async Task AddDayAsync(
        Guid planId,
        DateOnly date,
        int plannedMinutes,
        int plannedWords,
        int startWord,
        int endWord)
    {
        using var scope = Factory.Services.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<CatalogDbContext>();
        context.ReadingPlanDays.Add(new ReadingPlanDay
        {
            Id = Guid.NewGuid(),
            PlanId = planId,
            Date = date,
            PlannedMinutes = plannedMinutes,
            PlannedWords = plannedWords,
            StartWord = startWord,
            EndWord = endWord
        });
        await context.SaveChangesAsync();
    }

    private async Task SeedProgressAsync(Guid userId, Guid bookId, decimal percent, string status = "reading")
    {
        using var scope = Factory.Services.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<CatalogDbContext>();
        context.ReadingProgresses.Add(new ReadingProgress
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            BookId = bookId,
            LocationType = "epub",
            LocationVersion = 1,
            Location = "{}",
            Percent = percent,
            Status = status,
            UpdatedAt = DateTimeOffset.UtcNow
        });
        await context.SaveChangesAsync();
    }

    private async Task<(string Status, DateTimeOffset? CompletedAt)> GetPlanStateAsync(Guid planId)
    {
        using var scope = Factory.Services.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<CatalogDbContext>();
        var plan = await context.ReadingPlans.AsNoTracking().SingleAsync(p => p.Id == planId);
        return (plan.Status, plan.CompletedAt);
    }

    private static JsonElement FindItem(JsonElement json, Guid planId)
    {
        foreach (var item in json.GetProperty("items").EnumerateArray())
        {
            if (item.GetProperty("planId").GetGuid() == planId)
            {
                return item;
            }
        }

        Assert.Fail($"Plan {planId} not found in items.");
        return default;
    }

    [IntegrationFact]
    public async Task EmptyUser_GetsEmptySummary_AndAnonymousGets401()
    {
        var userId = Guid.NewGuid();

        using var anonymous = Factory.CreateClient();
        using var anonymousResponse = await anonymous.GetAsync("/books/plans/today");
        Assert.Equal(HttpStatusCode.Unauthorized, anonymousResponse.StatusCode);

        using var client = CreateClientFor(userId);
        using var response = await client.GetAsync("/books/plans/today");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var json = await ReadJsonAsync(response);
        Assert.Equal(0, json.GetProperty("todayGoalWords").GetInt32());
        Assert.Equal(0, json.GetProperty("todayRemainingWords").GetInt32());
        Assert.Equal(0, json.GetProperty("todayGoalMinutes").GetInt32());
        Assert.Equal(0, json.GetProperty("todayRemainingMinutes").GetInt32());
        Assert.Equal(0, json.GetProperty("items").GetArrayLength());
    }

    [IntegrationFact]
    public async Task ActivePlans_AggregatesGoals_IsolatesUsers_AndSorts()
    {
        var userA = Guid.NewGuid();
        var userB = Guid.NewGuid();
        var todayUtc = TodayIn("UTC");
        var todayKiritimati = TodayIn("Pacific/Kiritimati");

        var coverFileId = Guid.NewGuid();
        var bookAlpha = await Factory.SeedBookAsync(
            userA, "Alpha Book", authors: ["Author One"], coverFileId: coverFileId, wordCount: 1000);
        var bookBeta = await Factory.SeedBookAsync(
            userA, "Beta Book", authors: ["Author Two", "Author Three"], wordCount: 2000);
        var bookDone = await Factory.SeedBookAsync(
            userA, "Done Book", authors: ["Author Four"], wordCount: 1000);
        var bookOther = await Factory.SeedBookAsync(
            userB, "Other Book", authors: ["Author Five"], wordCount: 1000);

        var planAlpha = await SeedPlanAsync(userA, bookAlpha,
            timeZone: "UTC", wordCount: 1000, wordsPerMinute: 100,
            startDate: todayUtc.AddDays(-1), finishDate: todayUtc.AddDays(20));
        await AddDayAsync(planAlpha, todayUtc, plannedMinutes: 3, plannedWords: 300, startWord: 200, endWord: 500);
        await SeedProgressAsync(userA, bookAlpha, percent: 10m);

        var planBeta = await SeedPlanAsync(userA, bookBeta,
            timeZone: "Pacific/Kiritimati", wordCount: 2000, wordsPerMinute: 200,
            startDate: todayKiritimati, finishDate: todayKiritimati.AddDays(3),
            deadline: todayKiritimati.AddDays(10));
        await AddDayAsync(planBeta, todayKiritimati, plannedMinutes: 3, plannedWords: 600, startWord: 0, endWord: 600);
        await SeedProgressAsync(userA, bookBeta, percent: 25m);

        var planDone = await SeedPlanAsync(userA, bookDone,
            status: "completed", timeZone: "UTC", wordCount: 1000, wordsPerMinute: 100,
            startDate: todayUtc, finishDate: todayUtc.AddDays(2));
        await AddDayAsync(planDone, todayUtc, plannedMinutes: 10, plannedWords: 999, startWord: 0, endWord: 999);
        await SeedProgressAsync(userA, bookDone, percent: 50m);

        var planOther = await SeedPlanAsync(userB, bookOther,
            timeZone: "UTC", wordCount: 1000, wordsPerMinute: 100,
            startDate: todayUtc, finishDate: todayUtc.AddDays(2));
        await AddDayAsync(planOther, todayUtc, plannedMinutes: 10, plannedWords: 999, startWord: 0, endWord: 999);

        var metadataCallsBefore = Factory.FakeMetadata.CallCount;

        using var client = CreateClientFor(userA);
        using var response = await client.GetAsync("/books/plans/today");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var json = await ReadJsonAsync(response);
        Assert.Equal(metadataCallsBefore, Factory.FakeMetadata.CallCount);

        var items = json.GetProperty("items");
        Assert.Equal(2, items.GetArrayLength());

        // Sorted by FinishDate ASC: Beta (todayKiritimati + 3) before Alpha (todayUtc + 20).
        var first = items[0];
        Assert.Equal(planBeta, first.GetProperty("planId").GetGuid());
        Assert.Equal(bookBeta, first.GetProperty("bookId").GetGuid());
        Assert.Equal("Beta Book", first.GetProperty("title").GetString());
        Assert.Equal(
            new[] { "Author Two", "Author Three" }.OrderBy(a => a),
            first.GetProperty("authors").EnumerateArray().Select(a => a.GetString() ?? string.Empty).OrderBy(a => a));
        Assert.Equal(JsonValueKind.Null, first.GetProperty("coverUrl").ValueKind);
        Assert.Equal(todayKiritimati.ToString("yyyy-MM-dd"), first.GetProperty("today").GetString());
        Assert.Equal("Pacific/Kiritimati", first.GetProperty("timeZone").GetString());
        Assert.Equal(todayKiritimati.ToString("yyyy-MM-dd"), first.GetProperty("startDate").GetString());
        Assert.Equal(todayKiritimati.AddDays(3).ToString("yyyy-MM-dd"), first.GetProperty("finishDate").GetString());
        Assert.Equal(todayKiritimati.AddDays(10).ToString("yyyy-MM-dd"), first.GetProperty("deadline").GetString());
        Assert.Equal(200, first.GetProperty("wordsPerMinute").GetInt32());
        Assert.Equal(600, first.GetProperty("todayGoalWords").GetInt32());
        Assert.Equal(100, first.GetProperty("todayRemainingWords").GetInt32());
        Assert.Equal(3, first.GetProperty("todayGoalMinutes").GetInt32());
        Assert.Equal(1, first.GetProperty("todayRemainingMinutes").GetInt32());

        var second = items[1];
        Assert.Equal(planAlpha, second.GetProperty("planId").GetGuid());
        Assert.Equal(bookAlpha, second.GetProperty("bookId").GetGuid());
        Assert.Equal("Alpha Book", second.GetProperty("title").GetString());
        Assert.Equal(["Author One"],
            second.GetProperty("authors").EnumerateArray().Select(a => a.GetString() ?? string.Empty).ToArray());
        Assert.Equal($"https://storage.example/cover-{coverFileId}.jpg", second.GetProperty("coverUrl").GetString());
        Assert.Equal(todayUtc.ToString("yyyy-MM-dd"), second.GetProperty("today").GetString());
        Assert.Equal("UTC", second.GetProperty("timeZone").GetString());
        Assert.Equal(todayUtc.AddDays(-1).ToString("yyyy-MM-dd"), second.GetProperty("startDate").GetString());
        Assert.Equal(todayUtc.AddDays(20).ToString("yyyy-MM-dd"), second.GetProperty("finishDate").GetString());
        Assert.Equal(JsonValueKind.Null, second.GetProperty("deadline").ValueKind);
        Assert.Equal(100, second.GetProperty("wordsPerMinute").GetInt32());
        Assert.Equal(300, second.GetProperty("todayGoalWords").GetInt32());
        Assert.Equal(400, second.GetProperty("todayRemainingWords").GetInt32());
        Assert.Equal(3, second.GetProperty("todayGoalMinutes").GetInt32());
        Assert.Equal(4, second.GetProperty("todayRemainingMinutes").GetInt32());

        var sumGoalWords = items.EnumerateArray().Sum(i => i.GetProperty("todayGoalWords").GetInt32());
        var sumRemainingWords = items.EnumerateArray().Sum(i => i.GetProperty("todayRemainingWords").GetInt32());
        var sumGoalMinutes = items.EnumerateArray().Sum(i => i.GetProperty("todayGoalMinutes").GetInt32());
        var sumRemainingMinutes = items.EnumerateArray().Sum(i => i.GetProperty("todayRemainingMinutes").GetInt32());

        Assert.Equal(900, sumGoalWords);
        Assert.Equal(500, sumRemainingWords);
        Assert.Equal(6, sumGoalMinutes);
        Assert.Equal(5, sumRemainingMinutes);
        Assert.Equal(sumGoalWords, json.GetProperty("todayGoalWords").GetInt32());
        Assert.Equal(sumRemainingWords, json.GetProperty("todayRemainingWords").GetInt32());
        Assert.Equal(sumGoalMinutes, json.GetProperty("todayGoalMinutes").GetInt32());
        Assert.Equal(sumRemainingMinutes, json.GetProperty("todayRemainingMinutes").GetInt32());
    }

    [IntegrationFact]
    public async Task RestDayAndFutureStartPlans_AreIncludedWithZeroGoals()
    {
        var userId = Guid.NewGuid();
        var today = TodayIn("UTC");

        var workingBook = await Factory.SeedBookAsync(userId, "Working book", wordCount: 1000);
        var restBook = await Factory.SeedBookAsync(userId, "Rest day book", wordCount: 1000);
        var futureBook = await Factory.SeedBookAsync(userId, "Future book", wordCount: 1000);

        var workingPlan = await SeedPlanAsync(userId, workingBook,
            timeZone: "UTC", wordCount: 1000, wordsPerMinute: 100,
            startDate: today.AddDays(-1), finishDate: today.AddDays(5));
        await AddDayAsync(workingPlan, today, plannedMinutes: 3, plannedWords: 300, startWord: 0, endWord: 300);
        await SeedProgressAsync(userId, workingBook, percent: 0m);

        var restPlan = await SeedPlanAsync(userId, restBook,
            timeZone: "UTC", wordCount: 1000, wordsPerMinute: 100,
            startDate: today.AddDays(-2), finishDate: today.AddDays(10));
        await AddDayAsync(restPlan, today.AddDays(-1), plannedMinutes: 3, plannedWords: 300, startWord: 0, endWord: 300);
        await AddDayAsync(restPlan, today.AddDays(1), plannedMinutes: 3, plannedWords: 300, startWord: 0, endWord: 300);

        var futurePlan = await SeedPlanAsync(userId, futureBook,
            timeZone: "UTC", wordCount: 1000, wordsPerMinute: 100,
            startDate: today.AddDays(3), finishDate: today.AddDays(20));
        await AddDayAsync(futurePlan, today.AddDays(3), plannedMinutes: 3, plannedWords: 300, startWord: 0, endWord: 300);

        using var client = CreateClientFor(userId);
        using var response = await client.GetAsync("/books/plans/today");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var json = await ReadJsonAsync(response);
        Assert.Equal(3, json.GetProperty("items").GetArrayLength());

        var working = FindItem(json, workingPlan);
        Assert.Equal(300, working.GetProperty("todayGoalWords").GetInt32());
        Assert.Equal(300, working.GetProperty("todayRemainingWords").GetInt32());
        Assert.Equal(3, working.GetProperty("todayGoalMinutes").GetInt32());
        Assert.Equal(3, working.GetProperty("todayRemainingMinutes").GetInt32());

        foreach (var zeroPlan in new[] { restPlan, futurePlan })
        {
            var item = FindItem(json, zeroPlan);
            Assert.Equal(0, item.GetProperty("todayGoalWords").GetInt32());
            Assert.Equal(0, item.GetProperty("todayRemainingWords").GetInt32());
            Assert.Equal(0, item.GetProperty("todayGoalMinutes").GetInt32());
            Assert.Equal(0, item.GetProperty("todayRemainingMinutes").GetInt32());
        }

        var rest = FindItem(json, restPlan);
        Assert.Equal(today.AddDays(-2).ToString("yyyy-MM-dd"), rest.GetProperty("startDate").GetString());
        Assert.Equal(today.AddDays(10).ToString("yyyy-MM-dd"), rest.GetProperty("finishDate").GetString());

        var future = FindItem(json, futurePlan);
        Assert.Equal(today.AddDays(3).ToString("yyyy-MM-dd"), future.GetProperty("startDate").GetString());
        Assert.Equal(today.AddDays(20).ToString("yyyy-MM-dd"), future.GetProperty("finishDate").GetString());

        Assert.Equal(300, json.GetProperty("todayGoalWords").GetInt32());
        Assert.Equal(300, json.GetProperty("todayRemainingWords").GetInt32());
        Assert.Equal(3, json.GetProperty("todayGoalMinutes").GetInt32());
        Assert.Equal(3, json.GetProperty("todayRemainingMinutes").GetInt32());
    }

    [IntegrationFact]
    public async Task ClampsRemainingPerPlan_AndLazilyClosesFinishedPlans()
    {
        var userId = Guid.NewGuid();
        var today = TodayIn("UTC");

        var aheadBook = await Factory.SeedBookAsync(userId, "Ahead book", wordCount: 1000);
        var behindBook = await Factory.SeedBookAsync(userId, "Behind book", wordCount: 1000);
        var percentDoneBook = await Factory.SeedBookAsync(userId, "Percent done book", wordCount: 1000);
        var statusDoneBook = await Factory.SeedBookAsync(userId, "Status done book", wordCount: 1000);

        var aheadPlan = await SeedPlanAsync(userId, aheadBook,
            timeZone: "UTC", wordCount: 1000, wordsPerMinute: 100,
            startDate: today, finishDate: today.AddDays(5));
        await AddDayAsync(aheadPlan, today, plannedMinutes: 3, plannedWords: 300, startWord: 0, endWord: 300);
        await SeedProgressAsync(userId, aheadBook, percent: 40m);

        var behindPlan = await SeedPlanAsync(userId, behindBook,
            timeZone: "UTC", wordCount: 1000, wordsPerMinute: 100,
            startDate: today, finishDate: today.AddDays(5));
        await AddDayAsync(behindPlan, today, plannedMinutes: 3, plannedWords: 300, startWord: 0, endWord: 300);
        await SeedProgressAsync(userId, behindBook, percent: 10m);

        var percentDonePlan = await SeedPlanAsync(userId, percentDoneBook,
            timeZone: "UTC", wordCount: 1000, wordsPerMinute: 100,
            startDate: today, finishDate: today.AddDays(5));
        await AddDayAsync(percentDonePlan, today, plannedMinutes: 3, plannedWords: 300, startWord: 0, endWord: 300);
        await SeedProgressAsync(userId, percentDoneBook, percent: 100m, status: "reading");

        var statusDonePlan = await SeedPlanAsync(userId, statusDoneBook,
            timeZone: "UTC", wordCount: 1000, wordsPerMinute: 100,
            startDate: today, finishDate: today.AddDays(5));
        await AddDayAsync(statusDonePlan, today, plannedMinutes: 3, plannedWords: 300, startWord: 0, endWord: 300);
        await SeedProgressAsync(userId, statusDoneBook, percent: 50m, status: "finished");

        Assert.Equal("active", (await GetPlanStateAsync(percentDonePlan)).Status);
        Assert.Equal("active", (await GetPlanStateAsync(statusDonePlan)).Status);

        using var client = CreateClientFor(userId);
        using var response = await client.GetAsync("/books/plans/today");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var json = await ReadJsonAsync(response);
        Assert.Equal(2, json.GetProperty("items").GetArrayLength());

        var ahead = FindItem(json, aheadPlan);
        Assert.Equal(300, ahead.GetProperty("todayGoalWords").GetInt32());
        Assert.Equal(0, ahead.GetProperty("todayRemainingWords").GetInt32());
        Assert.Equal(0, ahead.GetProperty("todayRemainingMinutes").GetInt32());

        var behind = FindItem(json, behindPlan);
        Assert.Equal(300, behind.GetProperty("todayGoalWords").GetInt32());
        Assert.Equal(200, behind.GetProperty("todayRemainingWords").GetInt32());
        Assert.Equal(2, behind.GetProperty("todayRemainingMinutes").GetInt32());

        Assert.Equal(600, json.GetProperty("todayGoalWords").GetInt32());
        Assert.Equal(200, json.GetProperty("todayRemainingWords").GetInt32());
        Assert.Equal(6, json.GetProperty("todayGoalMinutes").GetInt32());
        Assert.Equal(2, json.GetProperty("todayRemainingMinutes").GetInt32());

        var percentDoneState = await GetPlanStateAsync(percentDonePlan);
        Assert.Equal("completed", percentDoneState.Status);
        Assert.NotNull(percentDoneState.CompletedAt);

        var statusDoneState = await GetPlanStateAsync(statusDonePlan);
        Assert.Equal("completed", statusDoneState.Status);
        Assert.NotNull(statusDoneState.CompletedAt);
    }

    [IntegrationFact]
    public async Task PresignFailure_DoesNotFailSummary()
    {
        var userId = Guid.NewGuid();
        var today = TodayIn("UTC");
        var coverFileId = Guid.NewGuid();

        var bookId = await Factory.SeedBookAsync(
            userId, "Cover fail book", authors: ["Cover Author"], coverFileId: coverFileId, wordCount: 1000);
        var planId = await SeedPlanAsync(userId, bookId,
            timeZone: "UTC", wordCount: 1000, wordsPerMinute: 100,
            startDate: today, finishDate: today.AddDays(5));
        await AddDayAsync(planId, today, plannedMinutes: 3, plannedWords: 300, startWord: 0, endWord: 300);

        Factory.FakeFiles.ThrowOnBatchPresign = true;

        try
        {
            using var client = CreateClientFor(userId);
            using var response = await client.GetAsync("/books/plans/today");
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);

            var json = await ReadJsonAsync(response);
            var item = FindItem(json, planId);
            Assert.Equal(JsonValueKind.Null, item.GetProperty("coverUrl").ValueKind);
            Assert.Equal(300, item.GetProperty("todayRemainingWords").GetInt32());
        }
        finally
        {
            Factory.FakeFiles.ThrowOnBatchPresign = false;
        }
    }
}
