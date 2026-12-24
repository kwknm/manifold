using System.Net;
using System.Text.Json;
using Catalog.Api.Database;
using Catalog.Api.Database.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;

namespace Catalog.Api.Tests.Integration;

[Collection("CatalogIntegration")]
public class ReviewIntegrationTests(CatalogApiFactory factory) : CatalogIntegrationTestBase(factory)
{
    private const string ValidLocation = "{\"type\":\"epub\"}";

    private static object ReviewBody(
        string content = "Great book!",
        decimal rating = 4.5m,
        Guid[]? quoteNoteIds = null) =>
        new { content, rating, quoteNoteIds };

    private static async Task<string?> ReadErrorCodeAsync(HttpResponseMessage response)
    {
        var json = await ReadJsonAsync(response);
        return json.TryGetProperty("code", out var code) ? code.GetString() : null;
    }

    private async Task<Guid> SeedNoteAsync(
        Guid userId,
        Guid bookId,
        string? quote,
        string? comment = null)
    {
        using var scope = Factory.Services.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<CatalogDbContext>();
        var now = DateTimeOffset.UtcNow;
        var note = new BookNote
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            BookId = bookId,
            LocationType = "epub",
            LocationVersion = 1,
            Location = ValidLocation,
            Quote = quote,
            Comment = comment,
            CreatedAt = now,
            UpdatedAt = now
        };
        context.BookNotes.Add(note);
        await context.SaveChangesAsync();
        return note.Id;
    }

    private async Task<Guid> SeedReviewAsync(
        Guid userId,
        Guid bookId,
        string authorName,
        string content,
        decimal rating,
        DateTimeOffset createdAt,
        Guid? id = null)
    {
        using var scope = Factory.Services.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<CatalogDbContext>();
        var review = new Review
        {
            Id = id ?? Guid.NewGuid(),
            UserId = userId,
            BookId = bookId,
            AuthorName = authorName,
            Content = content,
            Rating = rating,
            CreatedAt = createdAt,
            UpdatedAt = createdAt
        };
        context.Reviews.Add(review);
        await context.SaveChangesAsync();
        return review.Id;
    }

    private async Task<int> ReviewCountAsync(Guid? userId = null, Guid? bookId = null)
    {
        using var scope = Factory.Services.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<CatalogDbContext>();
        var query = context.Reviews.AsNoTracking().AsQueryable();

        if (userId.HasValue)
        {
            query = query.Where(row => row.UserId == userId.Value);
        }

        if (bookId.HasValue)
        {
            query = query.Where(row => row.BookId == bookId.Value);
        }

        return await query.CountAsync();
    }

    private async Task<int> ReviewLikeCountAsync(Guid? reviewId = null)
    {
        using var scope = Factory.Services.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<CatalogDbContext>();
        var query = context.ReviewLikes.AsNoTracking().AsQueryable();

        if (reviewId.HasValue)
        {
            query = query.Where(row => row.ReviewId == reviewId.Value);
        }

        return await query.CountAsync();
    }

    private async Task<int> ReviewQuoteCountAsync(Guid? reviewId = null)
    {
        using var scope = Factory.Services.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<CatalogDbContext>();
        var query = context.ReviewQuotes.AsNoTracking().AsQueryable();

        if (reviewId.HasValue)
        {
            query = query.Where(row => row.ReviewId == reviewId.Value);
        }

        return await query.CountAsync();
    }

    private async Task SetReviewUpdatedAtAsync(Guid reviewId, DateTimeOffset updatedAt)
    {
        using var scope = Factory.Services.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<CatalogDbContext>();
        var review = await context.Reviews.SingleAsync(row => row.Id == reviewId);
        review.UpdatedAt = updatedAt;
        await context.SaveChangesAsync();
    }

    [IntegrationFact]
    public async Task Migration_CreatesReviewTablesIndexesAndCascadeForeignKeys()
    {
        await using var connection = new NpgsqlConnection(Factory.ConnectionString);
        await connection.OpenAsync();

        foreach (var table in new[] { "Reviews", "ReviewLikes", "ReviewQuotes" })
        {
            await using var tableCmd = new NpgsqlCommand(
                "SELECT to_regclass(@name) IS NOT NULL", connection);
            tableCmd.Parameters.AddWithValue("name", $"\"{table}\"");
            Assert.Equal(true, await tableCmd.ExecuteScalarAsync());
        }

        foreach (var (table, index) in new[]
                 {
                     ("Reviews", "IX_Reviews_UserId_BookId"),
                     ("Reviews", "IX_Reviews_CreatedAt_Id"),
                     ("ReviewLikes", "IX_ReviewLikes_ReviewId_UserId"),
                     ("ReviewQuotes", "IX_ReviewQuotes_BookNoteId")
                 })
        {
            await using var indexCmd = new NpgsqlCommand(
                "SELECT indexname FROM pg_indexes WHERE tablename = @table AND indexname = @index",
                connection);
            indexCmd.Parameters.AddWithValue("table", table);
            indexCmd.Parameters.AddWithValue("index", index);
            Assert.Equal(index, await indexCmd.ExecuteScalarAsync());
        }

        foreach (var constraint in new[]
                 {
                     "FK_Reviews_Books_BookId",
                     "FK_ReviewLikes_Reviews_ReviewId",
                     "FK_ReviewQuotes_Reviews_ReviewId",
                     "FK_ReviewQuotes_BookNotes_BookNoteId"
                 })
        {
            await using var fkCmd = new NpgsqlCommand(
                "SELECT delete_rule FROM information_schema.referential_constraints WHERE constraint_name = @name",
                connection);
            fkCmd.Parameters.AddWithValue("name", constraint);
            Assert.Equal("CASCADE", await fkCmd.ExecuteScalarAsync());
        }
    }

    [IntegrationFact]
    public async Task Endpoints_RequireAuthentication()
    {
        var userId = Guid.NewGuid();
        var bookId = await Factory.SeedBookAsync(userId, "Book");
        var reviewId = Guid.NewGuid();
        using var anonymous = Factory.CreateClient();

        foreach (var request in new[]
                 {
                     new HttpRequestMessage(HttpMethod.Get, "/reviews"),
                     new HttpRequestMessage(HttpMethod.Get, $"/books/{bookId}/review"),
                     new HttpRequestMessage(HttpMethod.Post, $"/books/{bookId}/review")
                     {
                         Content = JsonBody(ReviewBody())
                     },
                     new HttpRequestMessage(HttpMethod.Put, $"/reviews/{reviewId}")
                     {
                         Content = JsonBody(ReviewBody())
                     },
                     new HttpRequestMessage(HttpMethod.Delete, $"/reviews/{reviewId}"),
                     new HttpRequestMessage(HttpMethod.Put, $"/reviews/{reviewId}/like"),
                     new HttpRequestMessage(HttpMethod.Delete, $"/reviews/{reviewId}/like")
                 })
        {
            using var response = await anonymous.SendAsync(request);
            Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        }
    }

    [IntegrationFact]
    public async Task Create_ReturnsPublicFieldsFromJwtAndBatchOnlyCoverPresign()
    {
        var userId = Guid.NewGuid();
        var otherUserId = Guid.NewGuid();
        var coverFileId = Guid.NewGuid();
        var fileId = Guid.NewGuid();
        var bookId = await Factory.SeedBookAsync(
            userId, "Covered Book", coverFileId: coverFileId, fileId: fileId);
        var noteId = await SeedNoteAsync(userId, bookId, "A quoted line", "A private comment");
        using var client = CreateClientFor(userId, "alice_reader");

        var singleCallsBefore = Factory.FakeFiles.SinglePresignCallCount;
        var batchCallsBefore = Factory.FakeFiles.BatchPresignCallCount;

        using var created = await client.PostAsync(
            $"/books/{bookId}/review",
            JsonBody(new
            {
                content = "  Great book!  ",
                rating = 4.5m,
                quoteNoteIds = new[] { noteId },
                authorName = "spoofed_name",
                userId = otherUserId
            }));

        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var raw = await created.Content.ReadAsStringAsync();
        Assert.DoesNotContain("spoofed_name", raw);
        Assert.DoesNotContain("A private comment", raw);

        using var doc = JsonDocument.Parse(raw);
        var json = doc.RootElement.Clone();
        var reviewId = json.GetProperty("id").GetString()!;
        Assert.Equal(bookId, json.GetProperty("bookId").GetGuid());
        Assert.Equal("Covered Book", json.GetProperty("bookTitle").GetString());
        Assert.Equal($"https://storage.example/cover-{coverFileId}.jpg",
            json.GetProperty("coverUrl").GetString());
        Assert.Equal("alice_reader", json.GetProperty("authorName").GetString());
        Assert.Equal("Great book!", json.GetProperty("content").GetString());
        Assert.Equal(4.5m, json.GetProperty("rating").GetDecimal());
        Assert.True(json.GetProperty("isMine").GetBoolean());
        Assert.False(json.GetProperty("isLikedByMe").GetBoolean());
        Assert.Equal(0, json.GetProperty("likesCount").GetInt32());
        Assert.Equal(new[] { noteId },
            json.GetProperty("quoteNoteIds").EnumerateArray().Select(e => e.GetGuid()).ToArray());
        Assert.Equal(new[] { "A quoted line" },
            json.GetProperty("quotes").EnumerateArray().Select(e => e.GetString()).ToArray());

        foreach (var forbidden in new[]
                 {
                     "fileId", "fileName", "contentType", "coverFileId", "isbn", "authors",
                     "tags", "pageCount", "userId", "email", "comment", "location"
                 })
        {
            Assert.False(json.TryGetProperty(forbidden, out _), $"Unexpected property {forbidden}");
        }

        Assert.Contains($"/reviews/{reviewId}", created.Headers.Location?.ToString());
        Assert.Equal(singleCallsBefore, Factory.FakeFiles.SinglePresignCallCount);
        Assert.True(Factory.FakeFiles.BatchPresignCallCount > batchCallsBefore);
    }

    [IntegrationFact]
    public async Task Create_WithoutCover_SkipsBatchPresignAndReturnsNullCover()
    {
        var userId = Guid.NewGuid();
        var bookId = await Factory.SeedBookAsync(userId, "No Cover Book");
        using var client = CreateClientFor(userId, "alice_reader");
        var batchCallsBefore = Factory.FakeFiles.BatchPresignCallCount;

        using (var created = await client.PostAsync(
                   $"/books/{bookId}/review", JsonBody(ReviewBody())))
        {
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
            var json = await ReadJsonAsync(created);
            Assert.Equal(JsonValueKind.Null, json.GetProperty("coverUrl").ValueKind);
        }

        using (var list = await client.GetAsync("/reviews"))
        {
            Assert.Equal(HttpStatusCode.OK, list.StatusCode);
            var json = await ReadJsonAsync(list);
            Assert.Equal(1, json.GetProperty("items").GetArrayLength());
            Assert.Equal(JsonValueKind.Null,
                json.GetProperty("items")[0].GetProperty("coverUrl").ValueKind);
        }

        Assert.Equal(batchCallsBefore, Factory.FakeFiles.BatchPresignCallCount);
    }

    [IntegrationFact]
    public async Task Create_EnforcesOnePerBookAndRaceReturns409()
    {
        var userId = Guid.NewGuid();
        var bookId = await Factory.SeedBookAsync(userId, "First Book");
        using var client = CreateClientFor(userId, "alice_reader");

        using (var first = await client.PostAsync(
                   $"/books/{bookId}/review", JsonBody(ReviewBody())))
        {
            Assert.Equal(HttpStatusCode.Created, first.StatusCode);
        }

        using (var second = await client.PostAsync(
                   $"/books/{bookId}/review", JsonBody(ReviewBody())))
        {
            Assert.Equal(HttpStatusCode.Conflict, second.StatusCode);
            Assert.Equal("Review.AlreadyExists", await ReadErrorCodeAsync(second));
        }

        Assert.Equal(1, await ReviewCountAsync(bookId: bookId));

        var raceBookId = await Factory.SeedBookAsync(userId, "Race Book");
        using var client1 = CreateClientFor(userId, "alice_reader");
        using var client2 = CreateClientFor(userId, "alice_reader");

        var responses = await Task.WhenAll(
            client1.PostAsync($"/books/{raceBookId}/review", JsonBody(ReviewBody())),
            client2.PostAsync($"/books/{raceBookId}/review", JsonBody(ReviewBody())));

        Assert.Equal(1, responses.Count(response => response.StatusCode == HttpStatusCode.Created));
        Assert.Equal(1, responses.Count(response => response.StatusCode == HttpStatusCode.Conflict));
        Assert.DoesNotContain(responses, response => (int)response.StatusCode >= 500);
        Assert.Equal(1, await ReviewCountAsync(bookId: raceBookId));

        foreach (var response in responses)
        {
            response.Dispose();
        }
    }

    [IntegrationFact]
    public async Task CreateAndGetOwn_RequireBookOwnership()
    {
        var userA = Guid.NewGuid();
        var userB = Guid.NewGuid();
        var bookA = await Factory.SeedBookAsync(userA, "Alice Book");
        var bookB = await Factory.SeedBookAsync(userB, "Bob Book");
        using var clientB = CreateClientFor(userB, "bob_reader");

        using (var createForeign = await clientB.PostAsync(
                   $"/books/{bookA}/review", JsonBody(ReviewBody())))
        {
            Assert.Equal(HttpStatusCode.NotFound, createForeign.StatusCode);
            Assert.Equal("Book.NotFound", await ReadErrorCodeAsync(createForeign));
        }

        using (var getForeign = await clientB.GetAsync($"/books/{bookA}/review"))
        {
            Assert.Equal(HttpStatusCode.NotFound, getForeign.StatusCode);
            Assert.Equal("Book.NotFound", await ReadErrorCodeAsync(getForeign));
        }

        using (var createMissing = await clientB.PostAsync(
                   $"/books/{Guid.NewGuid()}/review", JsonBody(ReviewBody())))
        {
            Assert.Equal(HttpStatusCode.NotFound, createMissing.StatusCode);
        }

        using (var getEmpty = await clientB.GetAsync($"/books/{bookB}/review"))
        {
            Assert.Equal(HttpStatusCode.NoContent, getEmpty.StatusCode);
            Assert.Equal(string.Empty, await getEmpty.Content.ReadAsStringAsync());
        }
    }

    [IntegrationFact]
    public async Task PublicFeed_ListsForeignReviewsWithoutBookAccess()
    {
        var userA = Guid.NewGuid();
        var userB = Guid.NewGuid();
        var coverA = Guid.NewGuid();
        var bookA = await Factory.SeedBookAsync(userA, "Alice Book", coverFileId: coverA);
        var noteA = await SeedNoteAsync(userA, bookA, "Alice quote", "Alice private comment");
        var bookB = await Factory.SeedBookAsync(userB, "Bob Book");
        using var clientA = CreateClientFor(userA, "alice_reader");
        using var clientB = CreateClientFor(userB, "bob_reader");

        using (var createA = await clientA.PostAsync(
                   $"/books/{bookA}/review",
                   JsonBody(ReviewBody("Alice review", 4.5m, [noteA]))))
        {
            Assert.Equal(HttpStatusCode.Created, createA.StatusCode);
        }

        string bobReviewId;
        using (var createB = await clientB.PostAsync(
                   $"/books/{bookB}/review", JsonBody(ReviewBody("Bob review", 3m))))
        {
            Assert.Equal(HttpStatusCode.Created, createB.StatusCode);
            bobReviewId = (await ReadJsonAsync(createB)).GetProperty("id").GetString()!;
        }

        using (var list = await clientB.GetAsync("/reviews"))
        {
            Assert.Equal(HttpStatusCode.OK, list.StatusCode);
            var items = (await ReadJsonAsync(list)).GetProperty("items").EnumerateArray().ToList();
            Assert.Equal(2, items.Count);

            var foreign = items.Single(item => item.GetProperty("content").GetString() == "Alice review");
            Assert.False(foreign.GetProperty("isMine").GetBoolean());
            Assert.Equal("alice_reader", foreign.GetProperty("authorName").GetString());
            Assert.Equal(JsonValueKind.Null, foreign.GetProperty("bookId").ValueKind);
            Assert.Equal(0, foreign.GetProperty("quoteNoteIds").GetArrayLength());
            Assert.Equal("Alice Book", foreign.GetProperty("bookTitle").GetString());
            Assert.Equal($"https://storage.example/cover-{coverA}.jpg",
                foreign.GetProperty("coverUrl").GetString());
            Assert.Equal(4.5m, foreign.GetProperty("rating").GetDecimal());
            Assert.Equal(new[] { "Alice quote" },
                foreign.GetProperty("quotes").EnumerateArray().Select(e => e.GetString()).ToArray());

            var own = items.Single(item => item.GetProperty("content").GetString() == "Bob review");
            Assert.True(own.GetProperty("isMine").GetBoolean());
            Assert.Equal("bob_reader", own.GetProperty("authorName").GetString());
            Assert.Equal(bobReviewId, own.GetProperty("id").GetString());
            Assert.Equal(bookB, own.GetProperty("bookId").GetGuid());
        }

        using (var foreignBook = await clientB.GetAsync($"/books/{bookA}"))
        {
            Assert.Equal(HttpStatusCode.NotFound, foreignBook.StatusCode);
        }

        using (var foreignFile = await clientB.GetAsync($"/books/{bookA}/file"))
        {
            Assert.Equal(HttpStatusCode.NotFound, foreignFile.StatusCode);
        }
    }

    [IntegrationFact]
    public async Task PublicFeed_SortsNewestFirstAndPaginatesWithClamps()
    {
        var bookIds = new List<Guid>();
        var baseTime = new DateTimeOffset(2026, 12, 20, 12, 0, 0, TimeSpan.Zero);

        for (var i = 0; i < 3; i++)
        {
            var userId = Guid.NewGuid();
            var bookId = await Factory.SeedBookAsync(userId, $"Book {i}");
            bookIds.Add(bookId);
            await SeedReviewAsync(userId, bookId, $"reader_{i}", $"Review {i}", 4m,
                baseTime.AddHours(i));
        }

        using var viewer = CreateClientFor(Guid.NewGuid(), "viewer");
        using (var all = await viewer.GetAsync("/reviews?page=1&pageSize=10"))
        {
            Assert.Equal(HttpStatusCode.OK, all.StatusCode);
            var json = await ReadJsonAsync(all);
            Assert.Equal(3, json.GetProperty("totalCount").GetInt32());
            var contents = json.GetProperty("items").EnumerateArray()
                .Select(item => item.GetProperty("content").GetString()).ToArray();
            Assert.Equal(new[] { "Review 2", "Review 1", "Review 0" }, contents);
        }

        using (var page2 = await viewer.GetAsync("/reviews?page=2&pageSize=2"))
        {
            var json = await ReadJsonAsync(page2);
            Assert.Equal(3, json.GetProperty("totalCount").GetInt32());
            Assert.Equal(2, json.GetProperty("page").GetInt32());
            Assert.Equal(2, json.GetProperty("pageSize").GetInt32());
            var items = json.GetProperty("items").EnumerateArray().ToList();
            Assert.Equal(1, items.Count);
            Assert.Equal("Review 0", items[0].GetProperty("content").GetString());
        }

        using (var clamped = await viewer.GetAsync("/reviews?page=0&pageSize=0"))
        {
            var json = await ReadJsonAsync(clamped);
            Assert.Equal(1, json.GetProperty("page").GetInt32());
            Assert.Equal(1, json.GetProperty("pageSize").GetInt32());
            Assert.Equal(1, json.GetProperty("items").GetArrayLength());
        }

        using (var bigPage = await viewer.GetAsync("/reviews?page=1&pageSize=500"))
        {
            var json = await ReadJsonAsync(bigPage);
            Assert.Equal(100, json.GetProperty("pageSize").GetInt32());
            Assert.Equal(3, json.GetProperty("items").GetArrayLength());
        }
    }

    [IntegrationFact]
    public async Task Create_ValidationErrors_Return400()
    {
        var userId = Guid.NewGuid();
        var bookId = await Factory.SeedBookAsync(userId, "Book");
        using var client = CreateClientFor(userId, "alice_reader");

        foreach (var rating in new[] { 0m, 0.3m, 1.25m, 5.5m, 6m })
        {
            using var response = await client.PostAsync(
                $"/books/{bookId}/review", JsonBody(ReviewBody(rating: rating)));
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            var json = await ReadJsonAsync(response);
            Assert.True(json.TryGetProperty("errors", out _));
        }

        foreach (var content in new[] { "", "   ", new string('x', 4001) })
        {
            using var response = await client.PostAsync(
                $"/books/{bookId}/review", JsonBody(ReviewBody(content: content)));
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            var json = await ReadJsonAsync(response);
            Assert.True(json.TryGetProperty("errors", out _));
        }

        Assert.Equal(0, await ReviewCountAsync());
    }

    [IntegrationFact]
    public async Task Create_InvalidQuotes_Return400AndDeduplicatesValidIds()
    {
        var userA = Guid.NewGuid();
        var userB = Guid.NewGuid();
        var bookA = await Factory.SeedBookAsync(userA, "Alice Book");
        var bookA2 = await Factory.SeedBookAsync(userA, "Alice Second Book");
        var commentOnly = await SeedNoteAsync(userA, bookA, null, "Only comment");
        var otherUserNote = await SeedNoteAsync(userB, bookA, "Other user quote");
        var otherBookNote = await SeedNoteAsync(userA, bookA2, "Other book quote");
        var validNote = await SeedNoteAsync(userA, bookA, "Valid quote");
        using var clientA = CreateClientFor(userA, "alice_reader");

        foreach (var quoteId in new[] { commentOnly, otherUserNote, otherBookNote, Guid.NewGuid() })
        {
            using var response = await clientA.PostAsync(
                $"/books/{bookA}/review",
                JsonBody(ReviewBody(quoteNoteIds: [quoteId])));
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            Assert.Equal("Review.InvalidQuotes", await ReadErrorCodeAsync(response));
        }

        Assert.Equal(0, await ReviewCountAsync());

        using var created = await clientA.PostAsync(
            $"/books/{bookA}/review",
            JsonBody(ReviewBody(quoteNoteIds: [validNote, validNote])));
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var json = await ReadJsonAsync(created);
        Assert.Equal(1, json.GetProperty("quotes").GetArrayLength());
        Assert.Equal(1, json.GetProperty("quoteNoteIds").GetArrayLength());
        Assert.Equal(1, await ReviewQuoteCountAsync());
    }

    [IntegrationFact]
    public async Task Update_EditsFieldsKeepsMetadataAndRejectsForeignAndInvalid()
    {
        var userA = Guid.NewGuid();
        var userB = Guid.NewGuid();
        var bookId = await Factory.SeedBookAsync(userA, "Alice Book");
        var noteOld = await SeedNoteAsync(userA, bookId, "Old quote");
        var noteNew = await SeedNoteAsync(userA, bookId, "New quote");
        using var clientA = CreateClientFor(userA, "alice_reader");
        using var clientARenamed = CreateClientFor(userA, "renamed_reader");
        using var clientB = CreateClientFor(userB, "bob_reader");

        string reviewId;
        DateTimeOffset createdAt;
        using (var created = await clientA.PostAsync(
                   $"/books/{bookId}/review",
                   JsonBody(ReviewBody("Old text", 4.5m, [noteOld]))))
        {
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
            var json = await ReadJsonAsync(created);
            reviewId = json.GetProperty("id").GetString()!;
            createdAt = DateTimeOffset.Parse(json.GetProperty("createdAt").GetString()!);
        }

        using (var like = await clientB.PutAsync($"/reviews/{reviewId}/like", null))
        {
            Assert.Equal(HttpStatusCode.OK, like.StatusCode);
        }

        var past = DateTimeOffset.UtcNow.AddHours(-1);
        await SetReviewUpdatedAtAsync(Guid.Parse(reviewId), past);

        using (var updated = await clientARenamed.PutAsync(
                   $"/reviews/{reviewId}",
                   JsonBody(ReviewBody("Updated text", 2.5m, [noteNew]))))
        {
            Assert.Equal(HttpStatusCode.OK, updated.StatusCode);
            var json = await ReadJsonAsync(updated);
            Assert.Equal("Updated text", json.GetProperty("content").GetString());
            Assert.Equal(2.5m, json.GetProperty("rating").GetDecimal());
            Assert.Equal("alice_reader", json.GetProperty("authorName").GetString());
            Assert.Equal("Alice Book", json.GetProperty("bookTitle").GetString());
            Assert.Equal(bookId, json.GetProperty("bookId").GetGuid());
            Assert.Equal(createdAt, DateTimeOffset.Parse(json.GetProperty("createdAt").GetString()!));
            Assert.True(DateTimeOffset.Parse(json.GetProperty("updatedAt").GetString()!) > past);
            Assert.Equal(1, json.GetProperty("likesCount").GetInt32());
            Assert.Equal(new[] { "New quote" },
                json.GetProperty("quotes").EnumerateArray().Select(e => e.GetString()).ToArray());
            Assert.Equal(new[] { noteNew },
                json.GetProperty("quoteNoteIds").EnumerateArray().Select(e => e.GetGuid()).ToArray());
        }

        using (var clearedEmpty = await clientA.PutAsync(
                   $"/reviews/{reviewId}",
                   JsonBody(ReviewBody("Updated text", 2.5m, []))))
        {
            Assert.Equal(HttpStatusCode.OK, clearedEmpty.StatusCode);
            var json = await ReadJsonAsync(clearedEmpty);
            Assert.Equal(0, json.GetProperty("quotes").GetArrayLength());
            Assert.Equal(0, json.GetProperty("quoteNoteIds").GetArrayLength());
        }

        using (var restored = await clientA.PutAsync(
                   $"/reviews/{reviewId}",
                   JsonBody(ReviewBody("Updated text", 2.5m, [noteNew]))))
        {
            Assert.Equal(HttpStatusCode.OK, restored.StatusCode);
            Assert.Equal(1, (await ReadJsonAsync(restored)).GetProperty("quotes").GetArrayLength());
        }

        using (var clearedNull = await clientA.PutAsync(
                   $"/reviews/{reviewId}",
                   JsonBody(ReviewBody("Updated text", 2.5m, null))))
        {
            Assert.Equal(HttpStatusCode.OK, clearedNull.StatusCode);
            var json = await ReadJsonAsync(clearedNull);
            Assert.Equal(0, json.GetProperty("quotes").GetArrayLength());
            Assert.Equal(0, json.GetProperty("quoteNoteIds").GetArrayLength());
        }

        using (var invalid = await clientA.PutAsync(
                   $"/reviews/{reviewId}",
                   JsonBody(ReviewBody("Bad text", 1m, [Guid.NewGuid()]))))
        {
            Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
            Assert.Equal("Review.InvalidQuotes", await ReadErrorCodeAsync(invalid));
        }

        using (var foreign = await clientB.PutAsync(
                   $"/reviews/{reviewId}",
                   JsonBody(ReviewBody("Hacked", 1m, []))))
        {
            Assert.Equal(HttpStatusCode.NotFound, foreign.StatusCode);
            Assert.Equal("Review.NotFound", await ReadErrorCodeAsync(foreign));
        }

        using (var missing = await clientA.PutAsync(
                   $"/reviews/{Guid.NewGuid()}",
                   JsonBody(ReviewBody("Missing", 1m, []))))
        {
            Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);
        }

        using var own = await clientA.GetAsync($"/books/{bookId}/review");
        Assert.Equal(HttpStatusCode.OK, own.StatusCode);
        var stored = await ReadJsonAsync(own);
        Assert.Equal("Updated text", stored.GetProperty("content").GetString());
        Assert.Equal(2.5m, stored.GetProperty("rating").GetDecimal());
        Assert.Equal(0, stored.GetProperty("quotes").GetArrayLength());
        Assert.Equal(1, stored.GetProperty("likesCount").GetInt32());
    }

    [IntegrationFact]
    public async Task Delete_RemovesReviewAndCascadesLikesAndQuotes()
    {
        var userA = Guid.NewGuid();
        var userB = Guid.NewGuid();
        var bookId = await Factory.SeedBookAsync(userA, "Alice Book");
        var noteId = await SeedNoteAsync(userA, bookId, "Quote");
        using var clientA = CreateClientFor(userA, "alice_reader");
        using var clientB = CreateClientFor(userB, "bob_reader");

        string reviewId;
        using (var created = await clientA.PostAsync(
                   $"/books/{bookId}/review",
                   JsonBody(ReviewBody(quoteNoteIds: [noteId]))))
        {
            reviewId = (await ReadJsonAsync(created)).GetProperty("id").GetString()!;
        }

        using (var like = await clientB.PutAsync($"/reviews/{reviewId}/like", null))
        {
            Assert.Equal(HttpStatusCode.OK, like.StatusCode);
        }

        using (var foreignDelete = await clientB.DeleteAsync($"/reviews/{reviewId}"))
        {
            Assert.Equal(HttpStatusCode.NotFound, foreignDelete.StatusCode);
        }

        Assert.Equal(1, await ReviewCountAsync());

        using (var delete = await clientA.DeleteAsync($"/reviews/{reviewId}"))
        {
            Assert.Equal(HttpStatusCode.NoContent, delete.StatusCode);
        }

        Assert.Equal(0, await ReviewCountAsync());
        Assert.Equal(0, await ReviewLikeCountAsync());
        Assert.Equal(0, await ReviewQuoteCountAsync());

        using (var deleteAgain = await clientA.DeleteAsync($"/reviews/{reviewId}"))
        {
            Assert.Equal(HttpStatusCode.NotFound, deleteAgain.StatusCode);
        }

        using var list = await clientB.GetAsync("/reviews");
        Assert.Equal(0, (await ReadJsonAsync(list)).GetProperty("items").GetArrayLength());
    }

    [IntegrationFact]
    public async Task Likes_AreIdempotentAndVisiblePerViewer()
    {
        var userA = Guid.NewGuid();
        var userB = Guid.NewGuid();
        var bookId = await Factory.SeedBookAsync(userA, "Alice Book");
        var secondBookId = await Factory.SeedBookAsync(userA, "Alice Second Book");
        using var clientA = CreateClientFor(userA, "alice_reader");
        using var clientB = CreateClientFor(userB, "bob_reader");

        string reviewId;
        using (var created = await clientA.PostAsync(
                   $"/books/{bookId}/review", JsonBody(ReviewBody())))
        {
            reviewId = (await ReadJsonAsync(created)).GetProperty("id").GetString()!;
        }

        using (var firstLike = await clientB.PutAsync($"/reviews/{reviewId}/like", null))
        {
            Assert.Equal(HttpStatusCode.OK, firstLike.StatusCode);
            var json = await ReadJsonAsync(firstLike);
            Assert.Equal(1, json.GetProperty("likesCount").GetInt32());
            Assert.True(json.GetProperty("isLikedByMe").GetBoolean());
        }

        using (var repeatLike = await clientB.PutAsync($"/reviews/{reviewId}/like", null))
        {
            var json = await ReadJsonAsync(repeatLike);
            Assert.Equal(1, json.GetProperty("likesCount").GetInt32());
            Assert.True(json.GetProperty("isLikedByMe").GetBoolean());
        }

        using (var ownerList = await clientA.GetAsync("/reviews"))
        {
            var item = (await ReadJsonAsync(ownerList)).GetProperty("items")[0];
            Assert.Equal(1, item.GetProperty("likesCount").GetInt32());
            Assert.False(item.GetProperty("isLikedByMe").GetBoolean());
        }

        using (var ownLike = await clientA.PutAsync($"/reviews/{reviewId}/like", null))
        {
            var json = await ReadJsonAsync(ownLike);
            Assert.Equal(2, json.GetProperty("likesCount").GetInt32());
            Assert.True(json.GetProperty("isLikedByMe").GetBoolean());
        }

        using (var unlike = await clientB.DeleteAsync($"/reviews/{reviewId}/like"))
        {
            Assert.Equal(HttpStatusCode.OK, unlike.StatusCode);
            var json = await ReadJsonAsync(unlike);
            Assert.Equal(1, json.GetProperty("likesCount").GetInt32());
            Assert.False(json.GetProperty("isLikedByMe").GetBoolean());
        }

        using (var unlikeAgain = await clientB.DeleteAsync($"/reviews/{reviewId}/like"))
        {
            var json = await ReadJsonAsync(unlikeAgain);
            Assert.Equal(1, json.GetProperty("likesCount").GetInt32());
            Assert.False(json.GetProperty("isLikedByMe").GetBoolean());
        }

        using (var missingLike = await clientB.PutAsync($"/reviews/{Guid.NewGuid()}/like", null))
        {
            Assert.Equal(HttpStatusCode.NotFound, missingLike.StatusCode);
            Assert.Equal("Review.NotFound", await ReadErrorCodeAsync(missingLike));
        }

        using (var missingUnlike = await clientB.DeleteAsync($"/reviews/{Guid.NewGuid()}/like"))
        {
            Assert.Equal(HttpStatusCode.NotFound, missingUnlike.StatusCode);
        }

        string secondReviewId;
        using (var createdSecond = await clientA.PostAsync(
                   $"/books/{secondBookId}/review", JsonBody(ReviewBody("Second review"))))
        {
            secondReviewId = (await ReadJsonAsync(createdSecond)).GetProperty("id").GetString()!;
        }

        using var clientB2 = CreateClientFor(userB, "bob_reader");
        var parallel = await Task.WhenAll(
            clientB.PutAsync($"/reviews/{secondReviewId}/like", null),
            clientB2.PutAsync($"/reviews/{secondReviewId}/like", null));

        Assert.All(parallel, response =>
        {
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            response.Dispose();
        });

        using var secondList = await clientB.GetAsync("/reviews");
        var secondItem = (await ReadJsonAsync(secondList)).GetProperty("items").EnumerateArray()
            .Single(item => item.GetProperty("id").GetString() == secondReviewId);
        Assert.Equal(1, secondItem.GetProperty("likesCount").GetInt32());
        Assert.True(secondItem.GetProperty("isLikedByMe").GetBoolean());
    }

    [IntegrationFact]
    public async Task DeletingQuoteNote_CascadesAttachmentOnly()
    {
        var userA = Guid.NewGuid();
        var bookId = await Factory.SeedBookAsync(userA, "Alice Book");
        var firstNote = await SeedNoteAsync(userA, bookId, "Quote one");
        var secondNote = await SeedNoteAsync(userA, bookId, "Quote two");
        using var clientA = CreateClientFor(userA, "alice_reader");

        using (var created = await clientA.PostAsync(
                   $"/books/{bookId}/review",
                   JsonBody(ReviewBody(quoteNoteIds: [firstNote, secondNote]))))
        {
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        }

        using (var deleteNote = await clientA.DeleteAsync(
                   $"/books/{bookId}/notes/{firstNote}"))
        {
            Assert.Equal(HttpStatusCode.NoContent, deleteNote.StatusCode);
        }

        using var own = await clientA.GetAsync($"/books/{bookId}/review");
        Assert.Equal(HttpStatusCode.OK, own.StatusCode);
        var json = await ReadJsonAsync(own);
        Assert.Equal(new[] { "Quote two" },
            json.GetProperty("quotes").EnumerateArray().Select(e => e.GetString()).ToArray());
        Assert.Equal(new[] { secondNote },
            json.GetProperty("quoteNoteIds").EnumerateArray().Select(e => e.GetGuid()).ToArray());
        Assert.Equal(1, await ReviewQuoteCountAsync());
    }

    [IntegrationFact]
    public async Task QuoteText_ComesLiveFromBookNote()
    {
        var userA = Guid.NewGuid();
        var bookId = await Factory.SeedBookAsync(userA, "Alice Book");
        var firstNote = await SeedNoteAsync(userA, bookId, "Original quote");
        var secondNote = await SeedNoteAsync(userA, bookId, "Second quote");
        using var clientA = CreateClientFor(userA, "alice_reader");

        string reviewId;
        using (var created = await clientA.PostAsync(
                   $"/books/{bookId}/review",
                   JsonBody(ReviewBody(quoteNoteIds: [firstNote, secondNote]))))
        {
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
            reviewId = (await ReadJsonAsync(created)).GetProperty("id").GetString()!;
        }

        using (var updateNote = await clientA.PutAsync(
                   $"/books/{bookId}/notes/{firstNote}",
                   JsonBody(new { quote = "Changed quote", comment = "Keeping comment" })))
        {
            Assert.Equal(HttpStatusCode.OK, updateNote.StatusCode);
        }

        using (var own = await clientA.GetAsync($"/books/{bookId}/review"))
        {
            var json = await ReadJsonAsync(own);
            var ids = json.GetProperty("quoteNoteIds").EnumerateArray().Select(e => e.GetGuid()).ToList();
            var quotes = json.GetProperty("quotes").EnumerateArray().Select(e => e.GetString()).ToList();
            Assert.Equal(new[] { firstNote, secondNote }, ids);
            var firstIndex = ids.IndexOf(firstNote);
            Assert.Equal("Changed quote", quotes[firstIndex]);
            var secondIndex = ids.IndexOf(secondNote);
            Assert.Equal("Second quote", quotes[secondIndex]);
        }

        using (var commentOnly = await clientA.PutAsync(
                   $"/books/{bookId}/notes/{firstNote}",
                   JsonBody(new { quote = (string?)null, comment = "Only comment now" })))
        {
            Assert.Equal(HttpStatusCode.OK, commentOnly.StatusCode);
        }

        using (var afterClear = await clientA.GetAsync($"/books/{bookId}/review"))
        {
            var json = await ReadJsonAsync(afterClear);
            Assert.Equal(new[] { secondNote },
                json.GetProperty("quoteNoteIds").EnumerateArray().Select(e => e.GetGuid()).ToArray());
            Assert.Equal(new[] { "Second quote" },
                json.GetProperty("quotes").EnumerateArray().Select(e => e.GetString()).ToArray());
        }

        using (var staleSave = await clientA.PutAsync(
                   $"/reviews/{reviewId}",
                   JsonBody(ReviewBody("Updated", 4m, [firstNote, secondNote]))))
        {
            Assert.Equal(HttpStatusCode.BadRequest, staleSave.StatusCode);
            Assert.Equal("Review.InvalidQuotes", await ReadErrorCodeAsync(staleSave));
        }
    }

    [IntegrationFact]
    public async Task DeletingBook_CascadesReviewLikesAndQuotes()
    {
        var userA = Guid.NewGuid();
        var userB = Guid.NewGuid();
        var bookId = await Factory.SeedBookAsync(userA, "Alice Book");
        var firstNote = await SeedNoteAsync(userA, bookId, "Quote one");
        var secondNote = await SeedNoteAsync(userA, bookId, "Quote two");
        using var clientA = CreateClientFor(userA, "alice_reader");
        using var clientB = CreateClientFor(userB, "bob_reader");

        string reviewId;
        using (var created = await clientA.PostAsync(
                   $"/books/{bookId}/review",
                   JsonBody(ReviewBody(quoteNoteIds: [firstNote, secondNote]))))
        {
            reviewId = (await ReadJsonAsync(created)).GetProperty("id").GetString()!;
        }

        using (var like = await clientB.PutAsync($"/reviews/{reviewId}/like", null))
        {
            Assert.Equal(HttpStatusCode.OK, like.StatusCode);
        }

        using (var deleteBook = await clientA.DeleteAsync($"/books/{bookId}"))
        {
            Assert.Equal(HttpStatusCode.NoContent, deleteBook.StatusCode);
        }

        Assert.Equal(0, await ReviewCountAsync());
        Assert.Equal(0, await ReviewLikeCountAsync());
        Assert.Equal(0, await ReviewQuoteCountAsync());

        using var list = await clientB.GetAsync("/reviews");
        Assert.Equal(0, (await ReadJsonAsync(list)).GetProperty("items").GetArrayLength());
    }

    [IntegrationFact]
    public async Task StorageFailure_DegradesCoverUrlToNull()
    {
        var userA = Guid.NewGuid();
        var cover = Guid.NewGuid();
        var bookId = await Factory.SeedBookAsync(userA, "Alice Book", coverFileId: cover);
        using var clientA = CreateClientFor(userA, "alice_reader");

        using (var created = await clientA.PostAsync(
                   $"/books/{bookId}/review", JsonBody(ReviewBody())))
        {
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        }

        Factory.FakeFiles.ThrowOnBatchPresign = true;
        try
        {
            using var list = await clientA.GetAsync("/reviews");
            Assert.Equal(HttpStatusCode.OK, list.StatusCode);
            var json = await ReadJsonAsync(list);
            var items = json.GetProperty("items").EnumerateArray().ToList();
            Assert.Equal(1, items.Count);
            Assert.Equal(JsonValueKind.Null, items[0].GetProperty("coverUrl").ValueKind);
        }
        finally
        {
            Factory.FakeFiles.ThrowOnBatchPresign = false;
        }
    }

    [IntegrationFact]
    public async Task HtmlContent_IsStoredAndReturnedAsPlainString()
    {
        var userA = Guid.NewGuid();
        var bookId = await Factory.SeedBookAsync(userA, "Alice Book");
        var noteId = await SeedNoteAsync(userA, bookId, "<script>alert(2)</script>");
        using var clientA = CreateClientFor(userA, "alice_reader");

        using (var created = await clientA.PostAsync(
                   $"/books/{bookId}/review",
                   JsonBody(ReviewBody("<script>alert(1)</script>", 4m, [noteId]))))
        {
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
            var json = await ReadJsonAsync(created);
            Assert.Equal("<script>alert(1)</script>", json.GetProperty("content").GetString());
            Assert.Equal("<script>alert(2)</script>",
                json.GetProperty("quotes")[0].GetString());
        }

        using var list = await clientA.GetAsync("/reviews");
        var item = (await ReadJsonAsync(list)).GetProperty("items")[0];
        Assert.Equal("<script>alert(1)</script>", item.GetProperty("content").GetString());
        Assert.Equal("<script>alert(2)</script>", item.GetProperty("quotes")[0].GetString());
    }

    [IntegrationFact]
    public async Task Update_QuoteFkRaceInsideTransaction_RollsBackAndReturns400()
    {
        var userA = Guid.NewGuid();
        var bookId = await Factory.SeedBookAsync(userA, "Race book");
        var oldNote = await SeedNoteAsync(userA, bookId, "Old quote");
        var newNote = await SeedNoteAsync(userA, bookId, "New quote");
        using var clientA = CreateClientFor(userA, "alice_reader");

        string reviewId;
        using (var created = await clientA.PostAsync(
                   $"/books/{bookId}/review",
                   JsonBody(ReviewBody("Old text", 4m, [oldNote]))))
        {
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
            reviewId = (await ReadJsonAsync(created)).GetProperty("id").GetString()!;
        }

        await using var admin = new NpgsqlConnection(Factory.ConnectionString);
        await admin.OpenAsync();

        try
        {
            await using (var setup = new NpgsqlCommand(
                """
                CREATE OR REPLACE FUNCTION test_delay_rq_insert() RETURNS trigger AS $$
                BEGIN PERFORM pg_sleep(0.4); RETURN NEW; END;
                $$ LANGUAGE plpgsql;
                CREATE TRIGGER trg_test_delay_rq BEFORE INSERT ON "ReviewQuotes"
                FOR EACH ROW EXECUTE FUNCTION test_delay_rq_insert();
                """, admin))
            {
                await setup.ExecuteNonQueryAsync();
            }

            var putTask = clientA.PutAsync(
                $"/reviews/{reviewId}",
                JsonBody(ReviewBody("New text", 2m, [newNote])));

            await Task.Delay(100);

            await using (var deleteNote = new NpgsqlCommand(
                "DELETE FROM \"BookNotes\" WHERE \"Id\" = @id", admin))
            {
                deleteNote.Parameters.AddWithValue("id", newNote);
                await deleteNote.ExecuteNonQueryAsync();
            }

            using var response = await putTask;
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            Assert.Equal("Review.InvalidQuotes", await ReadErrorCodeAsync(response));

            using var own = await clientA.GetAsync($"/books/{bookId}/review");
            Assert.Equal(HttpStatusCode.OK, own.StatusCode);
            var json = await ReadJsonAsync(own);
            Assert.Equal("Old text", json.GetProperty("content").GetString());
            Assert.Equal(4m, json.GetProperty("rating").GetDecimal());
            Assert.Equal(new[] { oldNote },
                json.GetProperty("quoteNoteIds").EnumerateArray().Select(e => e.GetGuid()).ToArray());
            Assert.Equal(new[] { "Old quote" },
                json.GetProperty("quotes").EnumerateArray().Select(e => e.GetString()).ToArray());
        }
        finally
        {
            await using var cleanup = new NpgsqlCommand(
                """
                DROP TRIGGER IF EXISTS trg_test_delay_rq ON "ReviewQuotes";
                DROP FUNCTION IF EXISTS test_delay_rq_insert();
                """, admin);
            await cleanup.ExecuteNonQueryAsync();
        }
    }
}
