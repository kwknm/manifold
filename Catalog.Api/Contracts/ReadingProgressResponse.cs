using Catalog.Api.Database.Entities;

namespace Catalog.Api.Contracts;

public sealed record ReadingProgressResponse(
    string LocationType,
    int LocationVersion,
    string Location,
    decimal Percent,
    string Status,
    DateTimeOffset UpdatedAt)
{
    public static ReadingProgressResponse FromEntity(ReadingProgress progress) => new(
        progress.LocationType,
        progress.LocationVersion,
        progress.Location,
        progress.Percent,
        progress.Status,
        progress.UpdatedAt);
}

public sealed record ReadingProgressLookup(ReadingProgressResponse? Progress);
