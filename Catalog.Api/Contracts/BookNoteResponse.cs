using Catalog.Api.Database.Entities;

namespace Catalog.Api.Contracts;

public sealed record BookNoteResponse(
    Guid Id,
    Guid BookId,
    string LocationType,
    int LocationVersion,
    string Location,
    string? Quote,
    string? Comment,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt)
{
    public static BookNoteResponse FromEntity(BookNote note) => new(
        note.Id,
        note.BookId,
        note.LocationType,
        note.LocationVersion,
        note.Location,
        note.Quote,
        note.Comment,
        note.CreatedAt,
        note.UpdatedAt);
}
