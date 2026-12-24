using Catalog.Api.Database.Entities;

namespace Catalog.Api.Contracts;

public sealed record BookmarkResponse(
    Guid Id,
    Guid BookId,
    string LocationType,
    int LocationVersion,
    string Location,
    DateTimeOffset CreatedAt)
{
    public static BookmarkResponse FromEntity(Bookmark bookmark) => new(
        bookmark.Id,
        bookmark.BookId,
        bookmark.LocationType,
        bookmark.LocationVersion,
        bookmark.Location,
        bookmark.CreatedAt);
}
