using System.Net;
using System.Text.Json;
using Catalog.Api.Database;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Catalog.Api.Tests.Integration;

[Collection("CatalogIntegration")]
public class ReadingPlanIntegrationTests(CatalogApiFactory factory) : CatalogIntegrationTestBase(factory)
{
    private static DateOnly TodayUtc => DateOnly.FromDateTime(DateTime.UtcNow);

    private static object PlanBody(
        DateOnly startDate,
        int? durationDays = 200,
        DateOnly? deadline = null,
        int[]? minutes = null,
        int wordsPerMinute = 100,
        object[]? overrides = null,
        string timeZone = "UTC")
    {
        return new
        {
            startDate = startDate.ToString("yyyy-MM-dd"),
            timeZone,
            deadline = deadline?.ToString("yyyy-MM-dd"),
            minutesByWeekday = minutes ?? [10, 10, 10, 10, 10, 10, 10],
            dateOverrides = overrides ?? [],
            wordsPerMinute
        };
    }

    [IntegrationFact]
    public async Task Plan_Crud_Lifecycle_And_CascadeDelete()
    {
        var userId = Guid.NewGuid();
        var today = TodayUtc;
        var bookId = await Factory.SeedBookAsync(userId, "Plan book", wordCount: 2000);
        using var client = CreateClientFor(userId);

        using var put = await client.PutAsync($"/books/{bookId}/plan", JsonBody(PlanBody(today)));
        Assert.Equal(HttpStatusCode.OK, put.StatusCode);
        var putJson = await ReadJsonAsync(put);
        var planId = putJson.GetProperty("id").GetGuid();
        Assert.Equal("active", putJson.GetProperty("status").GetString());
        Assert.Equal(2000, putJson.GetProperty("wordCount").GetInt32());
        var finishDate = DateOnly.Parse(putJson.GetProperty("finishDate").GetString()!);
        Assert.True(finishDate >= today);
        var daysCount = putJson.GetProperty("days").GetArrayLength();
        Assert.Equal(2, daysCount);

        using var get = await client.GetAsync($"/books/{bookId}/plan");
        Assert.Equal(HttpStatusCode.OK, get.StatusCode);
        var getJson = await ReadJsonAsync(get);
        Assert.Equal(today.ToString("yyyy-MM-dd"), getJson.GetProperty("today").GetString());
        Assert.Equal(2000, getJson.GetProperty("days").EnumerateArray().Sum(d => d.GetProperty("plannedWords").GetInt32()));
        Assert.Equal(2000, getJson.GetProperty("days")[daysCount - 1].GetProperty("endWord").GetInt32());
        Assert.Equal(1000, getJson.GetProperty("todayGoalWords").GetInt32());
        Assert.Equal(1000, getJson.GetProperty("todayRemainingWords").GetInt32());

        using var recalc = await client.PostAsync($"/books/{bookId}/plan/recalculate", null);
        Assert.Equal(HttpStatusCode.OK, recalc.StatusCode);

        using var delete = await client.DeleteAsync($"/books/{bookId}/plan");
        Assert.Equal(HttpStatusCode.NoContent, delete.StatusCode);
        using var afterDelete = await client.GetAsync($"/books/{bookId}/plan");
        Assert.Equal(HttpStatusCode.NoContent, afterDelete.StatusCode);

        using var putAgain = await client.PutAsync($"/books/{bookId}/plan", JsonBody(PlanBody(today)));
        Assert.Equal(HttpStatusCode.OK, putAgain.StatusCode);

        using var deleteBook = await client.DeleteAsync($"/books/{bookId}");
        Assert.Equal(HttpStatusCode.NoContent, deleteBook.StatusCode);

        using var scope = Factory.Services.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<CatalogDbContext>();
        Assert.Equal(0, await context.ReadingPlans.CountAsync(p => p.BookId == bookId));
        Assert.Equal(0, await context.ReadingPlanDays.CountAsync(d => d.PlanId == planId));
    }

    [IntegrationFact]
    public async Task ForeignBook_PlanEndpoints_Return404()
    {
        var ownerId = Guid.NewGuid();
        var attackerId = Guid.NewGuid();
        var bookId = await Factory.SeedBookAsync(ownerId, "Private", wordCount: 1000);
        using var owner = CreateClientFor(ownerId);
        using var attacker = CreateClientFor(attackerId);

        using var ownerPut = await owner.PutAsync($"/books/{bookId}/plan", JsonBody(PlanBody(TodayUtc)));
        Assert.Equal(HttpStatusCode.OK, ownerPut.StatusCode);

        using var get = await attacker.GetAsync($"/books/{bookId}/plan");
        using var put = await attacker.PutAsync($"/books/{bookId}/plan", JsonBody(PlanBody(TodayUtc)));
        using var recalc = await attacker.PostAsync($"/books/{bookId}/plan/recalculate", null);
        using var delete = await attacker.DeleteAsync($"/books/{bookId}/plan");
        using var preview = await attacker.PostAsync($"/books/{bookId}/plan/preview", JsonBody(PlanBody(TodayUtc)));
        using var volume = await attacker.GetAsync($"/books/{bookId}/reading-volume");

        Assert.Equal(HttpStatusCode.NotFound, get.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, put.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, recalc.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, delete.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, preview.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, volume.StatusCode);
    }

    [IntegrationFact]
    public async Task Preview_ReportsDeficit_AndPutRejectsUnreachableDeadline()
    {
        var userId = Guid.NewGuid();
        var today = TodayUtc;
        var bookId = await Factory.SeedBookAsync(userId, "Hard", wordCount: 10000);
        using var client = CreateClientFor(userId);
        var deadline = today.AddDays(2);

        using var preview = await client.PostAsync($"/books/{bookId}/plan/preview",
            JsonBody(PlanBody(today, deadline: deadline, minutes: [1, 1, 1, 1, 1, 1, 1])));
        Assert.Equal(HttpStatusCode.OK, preview.StatusCode);
        var json = await ReadJsonAsync(preview);
        Assert.False(json.GetProperty("feasible").GetBoolean());
        Assert.Equal("deadline", json.GetProperty("reason").GetString());
        Assert.True(json.GetProperty("shortfallMinutes").GetInt32() > 0);
        Assert.True(json.GetProperty("projectedFinishDate").ValueKind == JsonValueKind.String);

        using var put = await client.PutAsync($"/books/{bookId}/plan",
            JsonBody(PlanBody(today, deadline: deadline, minutes: [1, 1, 1, 1, 1, 1, 1])));
        Assert.Equal(HttpStatusCode.UnprocessableEntity, put.StatusCode);
        using var get = await client.GetAsync($"/books/{bookId}/plan");
        Assert.Equal(HttpStatusCode.NoContent, get.StatusCode);
    }

    [IntegrationFact]
    public async Task ReadingVolume_IsSingleFlight_CachesSuccess_AndGetPlanDoesNotCallMetadata()
    {
        var userId = Guid.NewGuid();
        var bookId = await Factory.SeedBookAsync(userId, "Old book");
        using var client = CreateClientFor(userId);
        Factory.FakeMetadata.OnGetReadingStats = async (_, ct) =>
        {
            await Task.Delay(150, ct);
            return new Shared.Protos.ReadingStatsResponse { WordCount = 4321, WordCountIsEstimated = true };
        };

        try
        {
            var calls = Enumerable.Range(0, 5)
                .Select(_ => client.GetAsync($"/books/{bookId}/reading-volume"))
                .ToArray();
            var responses = await Task.WhenAll(calls);
            Assert.All(responses, response =>
                Assert.Contains(response.StatusCode, new[] { HttpStatusCode.OK }));

            await WaitUntilAsync(async () =>
            {
                using var response = await client.GetAsync($"/books/{bookId}/reading-volume");
                var json = await ReadJsonAsync(response);
                return json.GetProperty("state").GetString() == "ready";
            });

            Assert.Equal(1, Factory.FakeMetadata.CallCount);

            using var volume = await client.GetAsync($"/books/{bookId}/reading-volume");
            var volumeJson = await ReadJsonAsync(volume);
            Assert.Equal("ready", volumeJson.GetProperty("state").GetString());
            Assert.Equal(4321, volumeJson.GetProperty("wordCount").GetInt32());
            Assert.True(volumeJson.GetProperty("wordCountIsEstimated").GetBoolean());

            var beforePlan = Factory.FakeMetadata.CallCount;
            using var put = await client.PutAsync($"/books/{bookId}/plan",
                JsonBody(PlanBody(TodayUtc, durationDays: 100000)));
            Assert.Equal(HttpStatusCode.OK, put.StatusCode);
            using var get = await client.GetAsync($"/books/{bookId}/plan");
            Assert.Equal(HttpStatusCode.OK, get.StatusCode);
            using var recalc = await client.PostAsync($"/books/{bookId}/plan/recalculate", null);
            Assert.Equal(HttpStatusCode.OK, recalc.StatusCode);
            Assert.Equal(beforePlan, Factory.FakeMetadata.CallCount);
        }
        finally
        {
            Factory.FakeMetadata.OnGetReadingStats = null;
        }
    }

    [IntegrationFact]
    public async Task ReadingVolume_FailureBackoff_ThenRetriesOnlyOnRequest()
    {
        var userId = Guid.NewGuid();
        var bookId = await Factory.SeedBookAsync(userId, "Failing book");
        using var client = CreateClientFor(userId);
        Factory.FakeMetadata.Fail();

        try
        {
            using (var first = await client.GetAsync($"/books/{bookId}/reading-volume"))
            {
                Assert.Equal(HttpStatusCode.OK, first.StatusCode);
            }

            await WaitUntilAsync(async () =>
            {
                using var response = await client.GetAsync($"/books/{bookId}/reading-volume");
                var json = await ReadJsonAsync(response);
                return json.GetProperty("state").GetString() == "failed";
            }, timeoutMs: 15000);

            Assert.Equal(1, Factory.FakeMetadata.CallCount);

            using var failed = await client.GetAsync($"/books/{bookId}/reading-volume");
            var failedJson = await ReadJsonAsync(failed);
            Assert.Equal("failed", failedJson.GetProperty("state").GetString());
            Assert.True(failedJson.GetProperty("retryAfterSeconds").GetInt32() > 0);
            Assert.Equal(1, Factory.FakeMetadata.CallCount);

            using (var scope = Factory.Services.CreateScope())
            {
                var context = scope.ServiceProvider.GetRequiredService<CatalogDbContext>();
                var book = await context.Books.SingleAsync(b => b.Id == bookId);
                Assert.Equal("Failed", book.WordCountStatus);
                Assert.Equal(1, book.WordCountFailureCount);
                Assert.NotNull(book.WordCountRetryAt);
                Assert.NotNull(book.WordCountErrorCode);

                book.WordCountRetryAt = DateTimeOffset.UtcNow.AddSeconds(-1);
                await context.SaveChangesAsync();
            }

            Factory.FakeMetadata.Return(777);
            using (var retry = await client.GetAsync($"/books/{bookId}/reading-volume"))
            {
                Assert.Equal(HttpStatusCode.OK, retry.StatusCode);
            }

            await WaitUntilAsync(async () =>
            {
                using var response = await client.GetAsync($"/books/{bookId}/reading-volume");
                var json = await ReadJsonAsync(response);
                return json.GetProperty("state").GetString() == "ready" &&
                       json.GetProperty("wordCount").GetInt32() == 777;
            });

            Assert.Equal(2, Factory.FakeMetadata.CallCount);

            using var scope2 = Factory.Services.CreateScope();
            var context2 = scope2.ServiceProvider.GetRequiredService<CatalogDbContext>();
            var readyBook = await context2.Books.SingleAsync(b => b.Id == bookId);
            Assert.Equal("Ready", readyBook.WordCountStatus);
            Assert.Equal(0, readyBook.WordCountFailureCount);
            Assert.Null(readyBook.WordCountRetryAt);
            Assert.Null(readyBook.WordCountErrorCode);
        }
        finally
        {
            Factory.FakeMetadata.OnGetReadingStats = null;
        }
    }

    [IntegrationFact]
    public async Task VolumePending_BlocksPreviewWith409Code()
    {
        var userId = Guid.NewGuid();
        var bookId = await Factory.SeedBookAsync(userId, "Pending volume");
        using var client = CreateClientFor(userId);
        var gate = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        Factory.FakeMetadata.OnGetReadingStats = async (_, _) =>
        {
            await gate.Task;
            return new Shared.Protos.ReadingStatsResponse { WordCount = 1000 };
        };

        try
        {
            using var preview = await client.PostAsync($"/books/{bookId}/plan/preview",
                JsonBody(PlanBody(TodayUtc)));
            Assert.Equal(HttpStatusCode.Conflict, preview.StatusCode);
            var json = await ReadJsonAsync(preview);
            Assert.Contains(json.GetProperty("code").GetString(),
                new[] { "BookVolumePending", "BookVolumeFailed" });
        }
        finally
        {
            gate.SetResult();
            Factory.FakeMetadata.OnGetReadingStats = null;
        }
    }

    [IntegrationFact]
    public async Task FinishingBook_ClosesActivePlanInSameTransaction()
    {
        var userId = Guid.NewGuid();
        var today = TodayUtc;
        var bookId = await Factory.SeedBookAsync(userId, "Finish me", wordCount: 1000);
        using var client = CreateClientFor(userId);

        using var put = await client.PutAsync($"/books/{bookId}/plan", JsonBody(PlanBody(today)));
        Assert.Equal(HttpStatusCode.OK, put.StatusCode);

        using var progress = await client.PutAsync($"/books/{bookId}/progress",
            ProgressBody(percent: 100m, status: "reading"));
        Assert.Equal(HttpStatusCode.OK, progress.StatusCode);

        using var scope = Factory.Services.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<CatalogDbContext>();
        var plan = await context.ReadingPlans.SingleAsync(p => p.BookId == bookId);
        Assert.Equal("completed", plan.Status);
        Assert.NotNull(plan.CompletedAt);

        using var get = await client.GetAsync($"/books/{bookId}/plan");
        Assert.Equal(HttpStatusCode.NoContent, get.StatusCode);
    }

    [IntegrationFact]
    public async Task Update_PreservesPastDays_AndRejectsUnreachablePastStart()
    {
        var userId = Guid.NewGuid();
        var today = TodayUtc;
        var bookId = await Factory.SeedBookAsync(userId, "History", wordCount: 5000);
        using var client = CreateClientFor(userId);

        using var put = await client.PutAsync($"/books/{bookId}/plan", JsonBody(PlanBody(today)));
        Assert.Equal(HttpStatusCode.OK, put.StatusCode);

        // Shift the stored plan and its days into the past to simulate elapsed days.
        var pastStart = today.AddDays(-3);
        int oldFirstDayEnd;
        using (var scope = Factory.Services.CreateScope())
        {
            var context = scope.ServiceProvider.GetRequiredService<CatalogDbContext>();
            var plan = await context.ReadingPlans.Include(p => p.Days).SingleAsync(p => p.BookId == bookId);
            plan.StartDate = pastStart;
            foreach (var day in plan.Days)
            {
                day.Date = day.Date.AddDays(-3);
            }

            await context.SaveChangesAsync();
            oldFirstDayEnd = plan.Days.OrderBy(d => d.Date).First().EndWord;
        }

        using var update = await client.PutAsync($"/books/{bookId}/plan",
            JsonBody(PlanBody(pastStart)));
        Assert.Equal(HttpStatusCode.OK, update.StatusCode);
        var json = await ReadJsonAsync(update);
        var firstDay = json.GetProperty("days").EnumerateArray().OrderBy(d => d.GetProperty("date").GetString()).First();
        Assert.Equal(pastStart.ToString("yyyy-MM-dd"), firstDay.GetProperty("date").GetString());
        Assert.Equal(oldFirstDayEnd, firstDay.GetProperty("endWord").GetInt32());

        using var changedPastStart = await client.PutAsync($"/books/{bookId}/plan",
            JsonBody(PlanBody(pastStart.AddDays(-1))));
        Assert.Equal(HttpStatusCode.UnprocessableEntity, changedPastStart.StatusCode);

        using var futureStart = await client.PutAsync($"/books/{bookId}/plan",
            JsonBody(PlanBody(today.AddDays(5))));
        Assert.Equal(HttpStatusCode.OK, futureStart.StatusCode);
        var futureJson = await ReadJsonAsync(futureStart);
        var futureDates = futureJson.GetProperty("days").EnumerateArray()
            .Select(day => day.GetProperty("date").GetString()!)
            .Where(date => string.CompareOrdinal(date, today.ToString("yyyy-MM-dd")) >= 0)
            .ToList();
        Assert.Equal(today.AddDays(5).ToString("yyyy-MM-dd"), futureDates.Min());
    }

    private static async Task WaitUntilAsync(Func<Task<bool>> condition, int timeoutMs = 30000)
    {
        var deadline = DateTime.UtcNow.AddMilliseconds(timeoutMs);

        while (DateTime.UtcNow < deadline)
        {
            if (await condition())
            {
                return;
            }

            await Task.Delay(50);
        }

        Assert.Fail("Condition was not met within the timeout.");
    }
}
