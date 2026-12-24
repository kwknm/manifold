using System.Net;
using System.Text.Json;
using Catalog.Api.Database;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;

namespace Catalog.Api.Tests.Integration;

[Collection("CatalogIntegration")]
public class BookmarkAndNoteIntegrationTests(CatalogApiFactory factory) : CatalogIntegrationTestBase(factory)
{
    private const string ValidLocation = "{\"type\":\"epub\",\"cfi\":\"epubcfi(/6/2!/4/2)\"}";

    private static object BookmarkBody(string location = ValidLocation) =>
        new { locationType = "epub", locationVersion = 1, location };

    private static object NoteBody(
        string location = ValidLocation,
        string? quote = "A quote",
        string? comment = "A comment") =>
        new { locationType = "epub", locationVersion = 1, location, quote, comment };

    [IntegrationFact]
    public async Task Migration_CreatesTablesIndexesAndCascadeForeignKeys()
    {
        using var scope = Factory.Services.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<CatalogDbContext>();
        var migrations = await context.Database.GetAppliedMigrationsAsync();
        Assert.Contains(migrations, name => name.Contains("AddBookmarksAndNotes"));

        await using var connection = new NpgsqlConnection(Factory.ConnectionString);
        await connection.OpenAsync();

        foreach (var table in new[] { "Bookmarks", "BookNotes" })
        {
            await using var tableCmd = new NpgsqlCommand(
                "SELECT to_regclass(@name) IS NOT NULL", connection);
            tableCmd.Parameters.AddWithValue("name", $"\"{table}\"");
            Assert.Equal(true, await tableCmd.ExecuteScalarAsync());
        }

        foreach (var (table, index) in new[]
                 {
                     ("Bookmarks", "IX_Bookmarks_UserId_BookId"),
                     ("BookNotes", "IX_BookNotes_UserId_BookId")
                 })
        {
            await using var indexCmd = new NpgsqlCommand(
                "SELECT indexname FROM pg_indexes WHERE tablename = @table AND indexname = @index", connection);
            indexCmd.Parameters.AddWithValue("table", table);
            indexCmd.Parameters.AddWithValue("index", index);
            Assert.Equal(index, await indexCmd.ExecuteScalarAsync());
        }

        foreach (var constraint in new[]
                 {
                     "FK_Bookmarks_Books_BookId",
                     "FK_BookNotes_Books_BookId"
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
    public async Task Bookmarks_CreateListDedupeAndDelete()
    {
        var userId = Guid.NewGuid();
        var bookId = await Factory.SeedBookAsync(userId, "Book");
        using var client = CreateClientFor(userId);

        using (var empty = await client.GetAsync($"/books/{bookId}/bookmarks"))
        {
            Assert.Equal(HttpStatusCode.OK, empty.StatusCode);
            Assert.Equal(0, (await ReadJsonAsync(empty)).GetArrayLength());
        }

        string firstId;
        var secondLocation = "{\"type\":\"epub\",\"cfi\":\"epubcfi(/6/4!/4/2)\"}";
        using (var created = await client.PostAsync($"/books/{bookId}/bookmarks", JsonBody(BookmarkBody())))
        {
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
            var json = await ReadJsonAsync(created);
            firstId = json.GetProperty("id").GetString()!;
            Assert.Equal(bookId, json.GetProperty("bookId").GetGuid());
            Assert.Equal("epub", json.GetProperty("locationType").GetString());
            Assert.Equal(1, json.GetProperty("locationVersion").GetInt32());
            Assert.Equal(ValidLocation, json.GetProperty("location").GetString());
            var createdAt = DateTimeOffset.Parse(json.GetProperty("createdAt").GetString()!);
            Assert.Equal(TimeSpan.Zero, createdAt.Offset);
        }

        using (var duplicate = await client.PostAsync(
                   $"/books/{bookId}/bookmarks", JsonBody(BookmarkBody())))
        {
            Assert.Equal(HttpStatusCode.OK, duplicate.StatusCode);
            Assert.Equal(firstId, (await ReadJsonAsync(duplicate)).GetProperty("id").GetString());
        }

        using (var second = await client.PostAsync(
                   $"/books/{bookId}/bookmarks", JsonBody(BookmarkBody(secondLocation))))
        {
            Assert.Equal(HttpStatusCode.Created, second.StatusCode);
        }

        using (var list = await client.GetAsync($"/books/{bookId}/bookmarks"))
        {
            Assert.Equal(HttpStatusCode.OK, list.StatusCode);
            var json = await ReadJsonAsync(list);
            Assert.Equal(2, json.GetArrayLength());
        }

        Assert.Equal(2, await BookmarkRowCountAsync(userId, bookId));

        using (var delete = await client.DeleteAsync($"/books/{bookId}/bookmarks/{firstId}"))
        {
            Assert.Equal(HttpStatusCode.NoContent, delete.StatusCode);
        }

        using (var deleteAgain = await client.DeleteAsync($"/books/{bookId}/bookmarks/{firstId}"))
        {
            Assert.Equal(HttpStatusCode.NotFound, deleteAgain.StatusCode);
        }
    }

    [IntegrationFact]
    public async Task Notes_CrudAndImmutableLocation()
    {
        var userId = Guid.NewGuid();
        var bookId = await Factory.SeedBookAsync(userId, "Book");
        using var client = CreateClientFor(userId);

        string noteId;
        using (var created = await client.PostAsync(
                   $"/books/{bookId}/notes",
                   JsonBody(new
                   {
                       locationType = "epub",
                       locationVersion = 1,
                       location = ValidLocation,
                       quote = "  A quote  ",
                       comment = "  A comment  "
                   })))
        {
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
            var json = await ReadJsonAsync(created);
            noteId = json.GetProperty("id").GetString()!;
            Assert.Equal("A quote", json.GetProperty("quote").GetString());
            Assert.Equal("A comment", json.GetProperty("comment").GetString());
            Assert.Equal(ValidLocation, json.GetProperty("location").GetString());
        }

        using (var commentOnly = await client.PostAsync(
                   $"/books/{bookId}/notes", JsonBody(NoteBody(quote: null, comment: "Only comment"))))
        {
            Assert.Equal(HttpStatusCode.Created, commentOnly.StatusCode);
            var json = await ReadJsonAsync(commentOnly);
            Assert.Equal(JsonValueKind.Null, json.GetProperty("quote").ValueKind);
            Assert.Equal("Only comment", json.GetProperty("comment").GetString());
        }

        using (var quoteOnly = await client.PostAsync(
                   $"/books/{bookId}/notes", JsonBody(NoteBody(quote: "Only quote", comment: null))))
        {
            Assert.Equal(HttpStatusCode.Created, quoteOnly.StatusCode);
            var json = await ReadJsonAsync(quoteOnly);
            Assert.Equal("Only quote", json.GetProperty("quote").GetString());
            Assert.Equal(JsonValueKind.Null, json.GetProperty("comment").ValueKind);
        }

        using var listBeforeUpdate = await client.GetAsync($"/books/{bookId}/notes");
        Assert.Equal(HttpStatusCode.OK, listBeforeUpdate.StatusCode);
        var beforeJson = await ReadJsonAsync(listBeforeUpdate);
        var createdAtBefore = beforeJson.EnumerateArray()
            .Single(note => note.GetProperty("id").GetString() == noteId)
            .GetProperty("createdAt").GetString()!;

        using (var updated = await client.PutAsync(
                   $"/books/{bookId}/notes/{noteId}",
                   JsonBody(new { quote = "Updated quote", comment = "Updated comment" })))
        {
            Assert.Equal(HttpStatusCode.OK, updated.StatusCode);
            var json = await ReadJsonAsync(updated);
            Assert.Equal("Updated quote", json.GetProperty("quote").GetString());
            Assert.Equal("Updated comment", json.GetProperty("comment").GetString());
            Assert.Equal(ValidLocation, json.GetProperty("location").GetString());
            Assert.Equal("epub", json.GetProperty("locationType").GetString());
            Assert.Equal(1, json.GetProperty("locationVersion").GetInt32());
            Assert.Equal(
                DateTimeOffset.Parse(createdAtBefore),
                DateTimeOffset.Parse(json.GetProperty("createdAt").GetString()!));
            var updatedAt = DateTimeOffset.Parse(json.GetProperty("updatedAt").GetString()!);
            var createdAt = DateTimeOffset.Parse(json.GetProperty("createdAt").GetString()!);
            Assert.True(updatedAt >= createdAt);
        }

        using (var emptyUpdate = await client.PutAsync(
                   $"/books/{bookId}/notes/{noteId}",
                   JsonBody(new { quote = (string?)null, comment = (string?)null })))
        {
            Assert.Equal(HttpStatusCode.BadRequest, emptyUpdate.StatusCode);
            var json = await ReadJsonAsync(emptyUpdate);
            Assert.True(json.TryGetProperty("errors", out _));
        }

        using (var delete = await client.DeleteAsync($"/books/{bookId}/notes/{noteId}"))
        {
            Assert.Equal(HttpStatusCode.NoContent, delete.StatusCode);
        }
    }

    [IntegrationFact]
    public async Task Ownership_ForeignMissingAndMismatchedIds_Return404()
    {
        var userA = Guid.NewGuid();
        var userB = Guid.NewGuid();
        var bookA1 = await Factory.SeedBookAsync(userA, "A1");
        var bookA2 = await Factory.SeedBookAsync(userA, "A2");
        var bookB = await Factory.SeedBookAsync(userB, "B");
        using var clientA = CreateClientFor(userA);
        using var clientB = CreateClientFor(userB);

        string bookmarkA1;
        string noteA1;
        using (var bookmark = await clientA.PostAsync($"/books/{bookA1}/bookmarks", JsonBody(BookmarkBody())))
        {
            Assert.Equal(HttpStatusCode.Created, bookmark.StatusCode);
            bookmarkA1 = (await ReadJsonAsync(bookmark)).GetProperty("id").GetString()!;
        }

        using (var note = await clientA.PostAsync($"/books/{bookA1}/notes", JsonBody(NoteBody())))
        {
            Assert.Equal(HttpStatusCode.Created, note.StatusCode);
            noteA1 = (await ReadJsonAsync(note)).GetProperty("id").GetString()!;
        }

        var missingBook = Guid.NewGuid();

        foreach (var bookId in new[] { bookA1, missingBook })
        {
            using var listBookmarks = await clientB.GetAsync($"/books/{bookId}/bookmarks");
            Assert.Equal(HttpStatusCode.NotFound, listBookmarks.StatusCode);
            using var createBookmark = await clientB.PostAsync(
                $"/books/{bookId}/bookmarks", JsonBody(BookmarkBody()));
            Assert.Equal(HttpStatusCode.NotFound, createBookmark.StatusCode);
            using var listNotes = await clientB.GetAsync($"/books/{bookId}/notes");
            Assert.Equal(HttpStatusCode.NotFound, listNotes.StatusCode);
            using var createNote = await clientB.PostAsync($"/books/{bookId}/notes", JsonBody(NoteBody()));
            Assert.Equal(HttpStatusCode.NotFound, createNote.StatusCode);
            using var updateNote = await clientB.PutAsync(
                $"/books/{bookId}/notes/{noteA1}",
                JsonBody(new { quote = "Hacked", comment = (string?)null }));
            Assert.Equal(HttpStatusCode.NotFound, updateNote.StatusCode);
            using var deleteNote = await clientB.DeleteAsync($"/books/{bookId}/notes/{noteA1}");
            Assert.Equal(HttpStatusCode.NotFound, deleteNote.StatusCode);
            using var deleteBookmark = await clientB.DeleteAsync(
                $"/books/{bookId}/bookmarks/{bookmarkA1}");
            Assert.Equal(HttpStatusCode.NotFound, deleteBookmark.StatusCode);
        }

        // Same user, own book A2, but entity from A1: the predicate must also match BookId.
        using (var updateMismatch = await clientA.PutAsync(
                   $"/books/{bookA2}/notes/{noteA1}",
                   JsonBody(new { quote = "Mismatch", comment = (string?)null })))
        {
            Assert.Equal(HttpStatusCode.NotFound, updateMismatch.StatusCode);
        }

        using (var deleteMismatch = await clientA.DeleteAsync($"/books/{bookA2}/notes/{noteA1}"))
        {
            Assert.Equal(HttpStatusCode.NotFound, deleteMismatch.StatusCode);
        }

        using (var deleteBookmarkMismatch = await clientA.DeleteAsync(
                   $"/books/{bookA2}/bookmarks/{bookmarkA1}"))
        {
            Assert.Equal(HttpStatusCode.NotFound, deleteBookmarkMismatch.StatusCode);
        }

        // User A still owns both rows, and update on own book A1 works.
        using (var ownNote = await clientA.PutAsync(
                   $"/books/{bookA1}/notes/{noteA1}",
                   JsonBody(new { quote = "Still mine", comment = (string?)null })))
        {
            Assert.Equal(HttpStatusCode.OK, ownNote.StatusCode);
        }

        Assert.Equal(1, await BookmarkRowCountAsync(userA, bookA1));
        Assert.Equal(1, await NoteRowCountAsync(userA, bookA1));

        // Unauthenticated requests to all 7 endpoints return 401.
        using var anonymous = Factory.CreateClient();
        using (var response = await anonymous.GetAsync($"/books/{bookA1}/bookmarks"))
            Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        using (var response = await anonymous.PostAsync(
                   $"/books/{bookA1}/bookmarks", JsonBody(BookmarkBody())))
            Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        using (var response = await anonymous.DeleteAsync($"/books/{bookA1}/bookmarks/{bookmarkA1}"))
            Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        using (var response = await anonymous.GetAsync($"/books/{bookA1}/notes"))
            Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        using (var response = await anonymous.PostAsync(
                   $"/books/{bookA1}/notes", JsonBody(NoteBody())))
            Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        using (var response = await anonymous.PutAsync(
                   $"/books/{bookA1}/notes/{noteA1}",
                   JsonBody(new { quote = "x", comment = (string?)null })))
            Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        using (var response = await anonymous.DeleteAsync($"/books/{bookA1}/notes/{noteA1}"))
            Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [IntegrationFact]
    public async Task Validation_InvalidPayloads_Return400AndStoreNothing()
    {
        var userId = Guid.NewGuid();
        var bookId = await Factory.SeedBookAsync(userId, "Book");
        using var client = CreateClientFor(userId);

        string noteId;
        using (var note = await client.PostAsync($"/books/{bookId}/notes", JsonBody(NoteBody())))
        {
            Assert.Equal(HttpStatusCode.Created, note.StatusCode);
            noteId = (await ReadJsonAsync(note)).GetProperty("id").GetString()!;
        }

        var invalidBookmarkBodies = new object[]
        {
            new { locationType = "mobi", locationVersion = 1, location = ValidLocation },
            new { locationType = "epub", locationVersion = 2, location = ValidLocation },
            new { locationType = "epub", locationVersion = 1, location = "" },
            new { locationType = "epub", locationVersion = 1, location = "   " },
            new { locationType = "epub", locationVersion = 1, location = new string('x', 2049) }
        };

        foreach (var body in invalidBookmarkBodies)
        {
            using var response = await client.PostAsync($"/books/{bookId}/bookmarks", JsonBody(body));
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            Assert.True((await ReadJsonAsync(response)).TryGetProperty("errors", out _));
        }

        var invalidNoteBodies = new object[]
        {
            new { locationType = "mobi", locationVersion = 1, location = ValidLocation, quote = "q", comment = (string?)null },
            new { locationType = "epub", locationVersion = 0, location = ValidLocation, quote = "q", comment = (string?)null },
            new { locationType = "epub", locationVersion = 1, location = new string('x', 2049), quote = "q", comment = (string?)null },
            new { locationType = "epub", locationVersion = 1, location = ValidLocation, quote = (string?)null, comment = (string?)null },
            new { locationType = "epub", locationVersion = 1, location = ValidLocation, quote = "   ", comment = "   " },
            new { locationType = "epub", locationVersion = 1, location = ValidLocation, quote = new string('q', 4001), comment = (string?)null },
            new { locationType = "epub", locationVersion = 1, location = ValidLocation, quote = (string?)null, comment = new string('c', 4001) }
        };

        foreach (var body in invalidNoteBodies)
        {
            using var response = await client.PostAsync($"/books/{bookId}/notes", JsonBody(body));
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            Assert.True((await ReadJsonAsync(response)).TryGetProperty("errors", out _));
        }

        foreach (var body in new object[]
                 {
                     new { quote = (string?)null, comment = (string?)null },
                     new { quote = "   ", comment = "   " },
                     new { quote = new string('q', 4001), comment = (string?)null },
                     new { quote = (string?)null, comment = new string('c', 4001) }
                 })
        {
            using var response = await client.PutAsync(
                $"/books/{bookId}/notes/{noteId}", JsonBody(body));
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            Assert.True((await ReadJsonAsync(response)).TryGetProperty("errors", out _));
        }

        Assert.Equal(0, await BookmarkRowCountAsync(userId, bookId));
        Assert.Equal(1, await NoteRowCountAsync(userId, bookId));
    }

    [IntegrationFact]
    public async Task DeleteBook_CascadesBookmarksAndNotes()
    {
        var userId = Guid.NewGuid();
        var bookToDelete = await Factory.SeedBookAsync(userId, "Delete me");
        var otherBook = await Factory.SeedBookAsync(userId, "Keep me");
        using var client = CreateClientFor(userId);

        foreach (var bookId in new[] { bookToDelete, otherBook })
        {
            using var bookmark = await client.PostAsync(
                $"/books/{bookId}/bookmarks", JsonBody(BookmarkBody()));
            Assert.Equal(HttpStatusCode.Created, bookmark.StatusCode);
            using var note = await client.PostAsync(
                $"/books/{bookId}/notes", JsonBody(NoteBody()));
            Assert.Equal(HttpStatusCode.Created, note.StatusCode);
        }

        using (var deleteBook = await client.DeleteAsync($"/books/{bookToDelete}"))
        {
            Assert.Equal(HttpStatusCode.NoContent, deleteBook.StatusCode);
        }

        Assert.Equal(0, await BookmarkRowCountAsync(userId, bookToDelete));
        Assert.Equal(0, await NoteRowCountAsync(userId, bookToDelete));
        Assert.Equal(1, await BookmarkRowCountAsync(userId, otherBook));
        Assert.Equal(1, await NoteRowCountAsync(userId, otherBook));
    }

    [IntegrationFact]
    public async Task LongCfiLocation_StoredWithoutBtreeError()
    {
        var userId = Guid.NewGuid();
        var bookId = await Factory.SeedBookAsync(userId, "Book");
        using var client = CreateClientFor(userId);

        var cfi = "epubcfi(/6/2!/4/" + new string('2', 1960) + ")";
        var location = $"{{\"type\":\"epub\",\"cfi\":\"{cfi}\"}}";
        Assert.InRange(location.Length, 2000, 2048);

        using var created = await client.PostAsync(
            $"/books/{bookId}/bookmarks", JsonBody(BookmarkBody(location)));
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        Assert.Equal(location, (await ReadJsonAsync(created)).GetProperty("location").GetString());

        using var note = await client.PostAsync(
            $"/books/{bookId}/notes", JsonBody(NoteBody(location: location)));
        Assert.Equal(HttpStatusCode.Created, note.StatusCode);
        Assert.Equal(location, (await ReadJsonAsync(note)).GetProperty("location").GetString());
    }

    private async Task<int> BookmarkRowCountAsync(Guid userId, Guid bookId)
    {
        using var scope = Factory.Services.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<CatalogDbContext>();
        return await context.Bookmarks
            .CountAsync(x => x.UserId == userId && x.BookId == bookId);
    }

    private async Task<int> NoteRowCountAsync(Guid userId, Guid bookId)
    {
        using var scope = Factory.Services.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<CatalogDbContext>();
        return await context.BookNotes
            .CountAsync(x => x.UserId == userId && x.BookId == bookId);
    }
}
