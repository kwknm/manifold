using System.Net;
using System.Text.Json;
using Catalog.Api.Database;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;

namespace Catalog.Api.Tests.Integration;

[Collection("CatalogIntegration")]
public class ReadingProgressIntegrationTests(CatalogApiFactory factory) : CatalogIntegrationTestBase(factory)
{
    private const string ValidLocation = "{\"type\":\"epub\",\"cfi\":\"epubcfi(/6/2!/4/2)\"}";

    [IntegrationFact]
    public async Task Migration_CreatesReadingProgressTableAndIndexes()
    {
        using var scope = Factory.Services.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<CatalogDbContext>();
        var migrations = await context.Database.GetAppliedMigrationsAsync();
        Assert.Contains(migrations, name => name.Contains("AddReadingProgress"));

        await using var connection = new NpgsqlConnection(Factory.ConnectionString);
        await connection.OpenAsync();

        await using (var cmd = new NpgsqlCommand(
            "SELECT indexname FROM pg_indexes WHERE tablename = 'ReadingProgress'", connection))
        await using (var reader = await cmd.ExecuteReaderAsync())
        {
            var indexes = new List<string>();
            while (await reader.ReadAsync())
            {
                indexes.Add(reader.GetString(0));
            }

            Assert.Contains("IX_ReadingProgress_UserId_BookId", indexes);
            Assert.Contains("IX_ReadingProgress_UserId_Status_UpdatedAt", indexes);
        }

        await using (var cmd = new NpgsqlCommand(
            "SELECT delete_rule FROM information_schema.referential_constraints WHERE constraint_name = 'FK_ReadingProgress_Books_BookId'",
            connection))
        {
            var deleteRule = await cmd.ExecuteScalarAsync();
            Assert.Equal("CASCADE", deleteRule);
        }
    }

    [IntegrationFact]
    public async Task GetProgress_NoRow_Returns204()
    {
        var userId = Guid.NewGuid();
        var bookId = await Factory.SeedBookAsync(userId, "Book");
        using var client = CreateClientFor(userId);

        using var response = await client.GetAsync($"/books/{bookId}/progress");

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.Equal(string.Empty, await response.Content.ReadAsStringAsync());
    }

    [IntegrationFact]
    public async Task PutProgress_CreatesRow_AndGetReturnsSameValues()
    {
        var userId = Guid.NewGuid();
        var bookId = await Factory.SeedBookAsync(userId, "Book");
        using var client = CreateClientFor(userId);

        using var put = await client.PutAsync($"/books/{bookId}/progress",
            ProgressBody(percent: 42.5m, status: "reading"));
        Assert.Equal(HttpStatusCode.OK, put.StatusCode);
        var putJson = await ReadJsonAsync(put);
        Assert.Equal("epub", putJson.GetProperty("locationType").GetString());
        Assert.Equal(1, putJson.GetProperty("locationVersion").GetInt32());
        Assert.Equal(42.5m, putJson.GetProperty("percent").GetDecimal());
        Assert.Equal("reading", putJson.GetProperty("status").GetString());
        var updatedAt = DateTimeOffset.Parse(putJson.GetProperty("updatedAt").GetString()!);
        Assert.Equal(TimeSpan.Zero, updatedAt.Offset);

        using var get = await client.GetAsync($"/books/{bookId}/progress");
        Assert.Equal(HttpStatusCode.OK, get.StatusCode);
        var getJson = await ReadJsonAsync(get);
        Assert.Equal(putJson.GetProperty("location").GetString(), getJson.GetProperty("location").GetString());
        Assert.Equal(42.5m, getJson.GetProperty("percent").GetDecimal());
        Assert.Equal("reading", getJson.GetProperty("status").GetString());
    }

    [IntegrationFact]
    public async Task PutProgress_NullPercent_PreservesExistingPercent()
    {
        var userId = Guid.NewGuid();
        var bookId = await Factory.SeedBookAsync(userId, "Book");
        using var client = CreateClientFor(userId);

        using var first = await client.PutAsync($"/books/{bookId}/progress",
            ProgressBody(percent: null, location: "{\"type\":\"epub\",\"cfi\":\"epubcfi(/6/2!/4/2)\"}"));
        Assert.Equal(HttpStatusCode.OK, first.StatusCode);
        var firstJson = await ReadJsonAsync(first);
        Assert.Equal(0m, firstJson.GetProperty("percent").GetDecimal());

        using var second = await client.PutAsync($"/books/{bookId}/progress",
            ProgressBody(percent: 42.5m, location: "{\"type\":\"epub\",\"cfi\":\"epubcfi(/6/4!/4/2)\"}"));
        Assert.Equal(HttpStatusCode.OK, second.StatusCode);

        using var third = await client.PutAsync($"/books/{bookId}/progress",
            ProgressBody(percent: null, location: "{\"type\":\"epub\",\"cfi\":\"epubcfi(/6/6!/4/2)\"}"));
        Assert.Equal(HttpStatusCode.OK, third.StatusCode);
        var thirdJson = await ReadJsonAsync(third);
        Assert.Equal(42.5m, thirdJson.GetProperty("percent").GetDecimal());
        Assert.Contains("/6/6!/4/2", thirdJson.GetProperty("location").GetString());
    }

    [IntegrationFact]
    public async Task PutProgress_RoundsPercent_AndStoresExplicitStatus()
    {
        var userId = Guid.NewGuid();
        using var client = CreateClientFor(userId);

        var bookA = await Factory.SeedBookAsync(userId, "A");
        using var a = await client.PutAsync($"/books/{bookA}/progress",
            ProgressBody(percent: 99.496m, status: "finished"));
        Assert.Equal(HttpStatusCode.OK, a.StatusCode);
        var aJson = await ReadJsonAsync(a);
        Assert.Equal(99.50m, aJson.GetProperty("percent").GetDecimal());
        Assert.Equal("finished", aJson.GetProperty("status").GetString());

        var bookB = await Factory.SeedBookAsync(userId, "B");
        using var b = await client.PutAsync($"/books/{bookB}/progress",
            ProgressBody(percent: 10m, status: "finished"));
        Assert.Equal(HttpStatusCode.OK, b.StatusCode);
        Assert.Equal("finished", (await ReadJsonAsync(b)).GetProperty("status").GetString());

        var bookC = await Factory.SeedBookAsync(userId, "C");
        using var c = await client.PutAsync($"/books/{bookC}/progress",
            ProgressBody(percent: 99.8m, status: "reading"));
        Assert.Equal(HttpStatusCode.OK, c.StatusCode);
        Assert.Equal("reading", (await ReadJsonAsync(c)).GetProperty("status").GetString());
    }

    [IntegrationTheory]
    [InlineData("mobi", 1, ValidLocation, 42.5, "reading")]
    [InlineData("EPUB", 1, ValidLocation, 42.5, "reading")]
    [InlineData("epub", 0, ValidLocation, 42.5, "reading")]
    [InlineData("epub", 2, ValidLocation, 42.5, "reading")]
    [InlineData("epub", 1, "", 42.5, "reading")]
    [InlineData("epub", 1, "   ", 42.5, "reading")]
    [InlineData("epub", 1, ValidLocation, -0.01, "reading")]
    [InlineData("epub", 1, ValidLocation, 100.01, "reading")]
    [InlineData("epub", 1, ValidLocation, 42.5, "unread")]
    [InlineData("epub", 1, ValidLocation, 42.5, "paused")]
    public async Task PutProgress_InvalidFields_Return400(
        string locationType, int locationVersion, string location, double percent, string status)
    {
        var userId = Guid.NewGuid();
        var bookId = await Factory.SeedBookAsync(userId, "Book");
        using var client = CreateClientFor(userId);

        using var response = await client.PutAsync($"/books/{bookId}/progress",
            ProgressBody(locationType, locationVersion, location, (decimal)percent, status));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.False(string.IsNullOrWhiteSpace(await response.Content.ReadAsStringAsync()));
    }

    [IntegrationFact]
    public async Task PutProgress_LocationLengthBoundary_IsEnforced()
    {
        var userId = Guid.NewGuid();
        var bookId = await Factory.SeedBookAsync(userId, "Book");
        using var client = CreateClientFor(userId);

        using var ok = await client.PutAsync($"/books/{bookId}/progress",
            ProgressBody(location: new string('x', 2048)));
        Assert.Equal(HttpStatusCode.OK, ok.StatusCode);

        using var tooLong = await client.PutAsync($"/books/{bookId}/progress",
            ProgressBody(location: new string('x', 2049)));
        Assert.Equal(HttpStatusCode.BadRequest, tooLong.StatusCode);
    }

    [IntegrationFact]
    public async Task Routes_WithoutToken_Return401()
    {
        var bookId = Guid.NewGuid();
        using var client = Factory.CreateClient();

        using var getProgress = await client.GetAsync($"/books/{bookId}/progress");
        using var putProgress = await client.PutAsync($"/books/{bookId}/progress", ProgressBody());
        using var deleteProgress = await client.DeleteAsync($"/books/{bookId}/progress");
        using var continueReading = await client.GetAsync("/books/continue-reading");

        Assert.Equal(HttpStatusCode.Unauthorized, getProgress.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, putProgress.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, deleteProgress.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, continueReading.StatusCode);
    }

    [IntegrationFact]
    public async Task ForeignBook_ProgressReturns404_WithoutWritesOrDeletes()
    {
        var ownerId = Guid.NewGuid();
        var attackerId = Guid.NewGuid();
        var bookId = await Factory.SeedBookAsync(ownerId, "Owner book");
        using var owner = CreateClientFor(ownerId);
        using var attacker = CreateClientFor(attackerId);

        using var ownerPut = await owner.PutAsync($"/books/{bookId}/progress", ProgressBody());
        Assert.Equal(HttpStatusCode.OK, ownerPut.StatusCode);

        using var get = await attacker.GetAsync($"/books/{bookId}/progress");
        using var put = await attacker.PutAsync($"/books/{bookId}/progress", ProgressBody(percent: 90m));
        using var delete = await attacker.DeleteAsync($"/books/{bookId}/progress");

        Assert.Equal(HttpStatusCode.NotFound, get.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, put.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, delete.StatusCode);
        Assert.Equal(0, await ProgressRowCountAsync(attackerId, bookId));
        using var ownerCheck = await owner.GetAsync($"/books/{bookId}/progress");
        Assert.Equal(HttpStatusCode.OK, ownerCheck.StatusCode);
    }

    [IntegrationFact]
    public async Task ForeignBook_FileEndpoint_Returns404_WithoutPresignCall()
    {
        var ownerId = Guid.NewGuid();
        var attackerId = Guid.NewGuid();
        var bookId = await Factory.SeedBookAsync(ownerId, "Owner book");
        using var attacker = CreateClientFor(attackerId);
        var before = Factory.FakeFiles.SinglePresignCallCount;

        using var response = await attacker.GetAsync($"/books/{bookId}/file");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Equal(before, Factory.FakeFiles.SinglePresignCallCount);
    }

    [IntegrationFact]
    public async Task GetBookFile_ReturnsSizeBytes()
    {
        var userId = Guid.NewGuid();
        var bookId = await Factory.SeedBookAsync(userId, "Book");
        using var client = CreateClientFor(userId);

        using var response = await client.GetAsync($"/books/{bookId}/file");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var json = await ReadJsonAsync(response);
        Assert.Equal(7340032L, json.GetProperty("sizeBytes").GetInt64());
    }

    [IntegrationFact]
    public async Task DeleteProgress_IsIdempotent()
    {
        var userId = Guid.NewGuid();
        var bookId = await Factory.SeedBookAsync(userId, "Book");
        using var client = CreateClientFor(userId);

        using var put = await client.PutAsync($"/books/{bookId}/progress", ProgressBody());
        Assert.Equal(HttpStatusCode.OK, put.StatusCode);

        using var delete1 = await client.DeleteAsync($"/books/{bookId}/progress");
        Assert.Equal(HttpStatusCode.NoContent, delete1.StatusCode);
        using var get = await client.GetAsync($"/books/{bookId}/progress");
        Assert.Equal(HttpStatusCode.NoContent, get.StatusCode);
        using var delete2 = await client.DeleteAsync($"/books/{bookId}/progress");
        Assert.Equal(HttpStatusCode.NoContent, delete2.StatusCode);
    }

    [IntegrationFact]
    public async Task DeleteBook_CascadesReadingProgress()
    {
        var userId = Guid.NewGuid();
        var bookId = await Factory.SeedBookAsync(userId, "Book");
        using var client = CreateClientFor(userId);

        using var put = await client.PutAsync($"/books/{bookId}/progress", ProgressBody());
        Assert.Equal(HttpStatusCode.OK, put.StatusCode);
        Assert.Equal(1, await ProgressRowCountAsync(userId, bookId));

        using var deleteBook = await client.DeleteAsync($"/books/{bookId}");
        Assert.Equal(HttpStatusCode.NoContent, deleteBook.StatusCode);
        Assert.Equal(0, await ProgressRowCountAsync(userId, bookId));
    }

    [IntegrationFact]
    public async Task ConcurrentFirstInsert_AllReturn200_AndSingleRowExists()
    {
        var userId = Guid.NewGuid();
        var bookId = await Factory.SeedBookAsync(userId, "Race book");
        var tasks = Enumerable.Range(0, 10).Select(async index =>
        {
            using var client = CreateClientFor(userId);
            using var response = await client.PutAsync($"/books/{bookId}/progress",
                ProgressBody(percent: index * 10m, status: "reading"));
            return response.StatusCode;
        }).ToArray();

        var statuses = await Task.WhenAll(tasks);

        Assert.All(statuses, status => Assert.Equal(HttpStatusCode.OK, status));
        Assert.Equal(1, await ProgressRowCountAsync(userId, bookId));
        var stored = await GetStoredProgressAsync(userId, bookId);
        Assert.NotNull(stored);
        Assert.InRange(stored.Value.Percent, 0m, 100m);
    }

    [IntegrationFact]
    public async Task ContinueReading_FiltersByOwnerAndStatus_OrdersAndLimits()
    {
        var userId = Guid.NewGuid();
        var otherUserId = Guid.NewGuid();
        using var client = CreateClientFor(userId);

        var b1 = await Factory.SeedBookAsync(userId, "B1", ["Author One"]);
        var b2 = await Factory.SeedBookAsync(userId, "B2", ["Author Two"]);
        var b3 = await Factory.SeedBookAsync(userId, "B3");
        var b4 = await Factory.SeedBookAsync(userId, "B4");
        var foreign = await Factory.SeedBookAsync(otherUserId, "Foreign");

        using var p1 = await client.PutAsync($"/books/{b1}/progress", ProgressBody(percent: 10m));
        using var p2 = await client.PutAsync($"/books/{b2}/progress", ProgressBody(percent: 20m));
        using var p3 = await client.PutAsync($"/books/{b3}/progress", ProgressBody(percent: 100m, status: "finished"));
        using var p4 = await client.PutAsync($"/books/{b4}/progress", ProgressBody(percent: 30m));
        using var otherClient = CreateClientFor(otherUserId);
        using var pf = await otherClient.PutAsync($"/books/{foreign}/progress", ProgressBody());

        var t1 = DateTimeOffset.UtcNow.AddMinutes(-10);
        var t2 = DateTimeOffset.UtcNow;
        await SetUpdatedAtAsync(userId, b1, t1);
        await SetUpdatedAtAsync(userId, b2, t2);
        await SetUpdatedAtAsync(userId, b4, t2);

        using var response = await client.GetAsync("/books/continue-reading");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var json = await ReadJsonAsync(response);
        var ids = json.EnumerateArray().Select(item => item.GetProperty("id").GetGuid()).ToList();
        var expectedTie = new[] { b2, b4 }.OrderBy(id => id).ToArray();

        Assert.Equal(3, ids.Count);
        Assert.Equal(expectedTie, ids.Take(2).ToArray());
        Assert.Equal(b1, ids[2]);
        Assert.DoesNotContain(b3, ids);
        Assert.DoesNotContain(foreign, ids);
        var first = json.EnumerateArray().First();
        Assert.NotEmpty(first.GetProperty("authors").EnumerateArray().ToArray());
        Assert.True(first.TryGetProperty("percent", out _));

        using var limited = await client.GetAsync("/books/continue-reading?limit=1");
        Assert.Equal(HttpStatusCode.OK, limited.StatusCode);
        var limitedJson = await ReadJsonAsync(limited);
        Assert.Single(limitedJson.EnumerateArray());
        Assert.Equal(ids[0], limitedJson[0].GetProperty("id").GetGuid());

        using var high = await client.GetAsync("/books/continue-reading?limit=999");
        Assert.Equal(HttpStatusCode.OK, high.StatusCode);
        Assert.Equal(3, (await ReadJsonAsync(high)).GetArrayLength());
    }

    [IntegrationFact]
    public async Task ContinueReading_CoverEnrichment_IsBatchedAndNonFatal()
    {
        var userId = Guid.NewGuid();
        using var client = CreateClientFor(userId);
        var b1 = await Factory.SeedBookAsync(userId, "Covered 1", coverFileId: Guid.NewGuid());
        var b2 = await Factory.SeedBookAsync(userId, "Covered 2", coverFileId: Guid.NewGuid());

        using var p1 = await client.PutAsync($"/books/{b1}/progress", ProgressBody());
        using var p2 = await client.PutAsync($"/books/{b2}/progress", ProgressBody());
        var batchBefore = Factory.FakeFiles.BatchPresignCallCount;

        using var response = await client.GetAsync("/books/continue-reading");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(batchBefore + 1, Factory.FakeFiles.BatchPresignCallCount);
        var json = await ReadJsonAsync(response);
        Assert.All(json.EnumerateArray(),
            item => Assert.False(string.IsNullOrWhiteSpace(item.GetProperty("coverUrl").GetString())));

        Factory.FakeFiles.ThrowOnBatchPresign = true;
        try
        {
            using var degraded = await client.GetAsync("/books/continue-reading");
            Assert.Equal(HttpStatusCode.OK, degraded.StatusCode);
            var degradedJson = await ReadJsonAsync(degraded);
            Assert.Equal(2, degradedJson.GetArrayLength());
            Assert.All(degradedJson.EnumerateArray(),
                item => Assert.Equal(JsonValueKind.Null, item.GetProperty("coverUrl").ValueKind));
        }
        finally
        {
            Factory.FakeFiles.ThrowOnBatchPresign = false;
        }
    }

    [IntegrationFact]
    public async Task ContinueReading_Empty_ReturnsEmptyArray()
    {
        var userId = Guid.NewGuid();
        using var client = CreateClientFor(userId);

        using var response = await client.GetAsync("/books/continue-reading");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(0, (await ReadJsonAsync(response)).GetArrayLength());
    }
}
