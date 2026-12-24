namespace Catalog.Api.Contracts;

public sealed record ContinueReadingItemResponse(
    Guid Id,
    string Title,
    IReadOnlyList<string> Authors,
    string? CoverUrl,
    decimal Percent,
    DateTimeOffset UpdatedAt);
