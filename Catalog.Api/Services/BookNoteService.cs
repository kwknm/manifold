using Catalog.Api.Contracts;
using Catalog.Api.Database;
using Catalog.Api.Database.Entities;
using Catalog.Api.Errors;
using ErrorOr;
using Microsoft.EntityFrameworkCore;

namespace Catalog.Api.Services;

public interface IBookNoteService
{
    Task<ErrorOr<List<BookNoteResponse>>> GetAllAsync(
        Guid bookId, Guid userId, CancellationToken ct = default);

    Task<ErrorOr<BookNoteResponse>> CreateAsync(
        Guid bookId, CreateBookNoteRequest request, Guid userId, CancellationToken ct = default);

    Task<ErrorOr<BookNoteResponse>> UpdateAsync(
        Guid bookId, Guid noteId, UpdateBookNoteRequest request, Guid userId, CancellationToken ct = default);

    Task<ErrorOr<Success>> DeleteAsync(
        Guid bookId, Guid noteId, Guid userId, CancellationToken ct = default);
}

public sealed class BookNoteService(
    CatalogDbContext context,
    TimeProvider timeProvider,
    ILogger<BookNoteService> logger) : IBookNoteService
{
    public async Task<ErrorOr<List<BookNoteResponse>>> GetAllAsync(
        Guid bookId, Guid userId, CancellationToken ct = default)
    {
        var ownsBook = await context.Books
            .AsNoTracking()
            .AnyAsync(x => x.Id == bookId && x.UserId == userId, ct);

        if (!ownsBook)
        {
            return CatalogErrors.Book.NotFound;
        }

        var notes = await context.BookNotes
            .AsNoTracking()
            .Where(x => x.BookId == bookId && x.UserId == userId)
            .OrderBy(x => x.CreatedAt)
            .ThenBy(x => x.Id)
            .ToListAsync(ct);

        return notes.Select(BookNoteResponse.FromEntity).ToList();
    }

    public async Task<ErrorOr<BookNoteResponse>> CreateAsync(
        Guid bookId, CreateBookNoteRequest request, Guid userId, CancellationToken ct = default)
    {
        var ownsBook = await context.Books
            .AsNoTracking()
            .AnyAsync(x => x.Id == bookId && x.UserId == userId, ct);

        if (!ownsBook)
        {
            return CatalogErrors.Book.NotFound;
        }

        var now = timeProvider.GetUtcNow();
        var note = new BookNote
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            BookId = bookId,
            LocationType = request.LocationType,
            LocationVersion = request.LocationVersion,
            Location = request.Location,
            Quote = NormalizeText(request.Quote),
            Comment = NormalizeText(request.Comment),
            CreatedAt = now,
            UpdatedAt = now
        };

        try
        {
            await context.BookNotes.AddAsync(note, ct);
            await context.SaveChangesAsync(ct);
        }
        catch (DbUpdateException ex)
        {
            logger.LogError(ex,
                "Failed to save note for book {BookId} and user {UserId}", bookId, userId);
            context.ChangeTracker.Clear();

            var stillOwnsBook = await context.Books
                .AsNoTracking()
                .AnyAsync(x => x.Id == bookId && x.UserId == userId, ct);

            if (!stillOwnsBook)
            {
                return CatalogErrors.Book.NotFound;
            }

            return CatalogErrors.BookNote.FailedToCreate;
        }

        return BookNoteResponse.FromEntity(note);
    }

    public async Task<ErrorOr<BookNoteResponse>> UpdateAsync(
        Guid bookId, Guid noteId, UpdateBookNoteRequest request, Guid userId, CancellationToken ct = default)
    {
        var ownsBook = await context.Books
            .AsNoTracking()
            .AnyAsync(x => x.Id == bookId && x.UserId == userId, ct);

        if (!ownsBook)
        {
            return CatalogErrors.Book.NotFound;
        }

        var note = await context.BookNotes
            .SingleOrDefaultAsync(x => x.Id == noteId && x.BookId == bookId && x.UserId == userId, ct);

        if (note is null)
        {
            return CatalogErrors.BookNote.NotFound;
        }

        note.Quote = NormalizeText(request.Quote);
        note.Comment = NormalizeText(request.Comment);
        note.UpdatedAt = timeProvider.GetUtcNow();

        try
        {
            await context.SaveChangesAsync(ct);
        }
        catch (DbUpdateException ex)
        {
            logger.LogError(ex,
                "Failed to update note {NoteId} for book {BookId} and user {UserId}",
                noteId, bookId, userId);
            context.ChangeTracker.Clear();
            return CatalogErrors.BookNote.FailedToUpdate;
        }

        return BookNoteResponse.FromEntity(note);
    }

    public async Task<ErrorOr<Success>> DeleteAsync(
        Guid bookId, Guid noteId, Guid userId, CancellationToken ct = default)
    {
        var ownsBook = await context.Books
            .AsNoTracking()
            .AnyAsync(x => x.Id == bookId && x.UserId == userId, ct);

        if (!ownsBook)
        {
            return CatalogErrors.Book.NotFound;
        }

        var rows = await context.BookNotes
            .Where(x => x.Id == noteId && x.BookId == bookId && x.UserId == userId)
            .ExecuteDeleteAsync(ct);

        return rows == 0 ? CatalogErrors.BookNote.NotFound : Result.Success;
    }

    private static string? NormalizeText(string? value) =>
        string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}
