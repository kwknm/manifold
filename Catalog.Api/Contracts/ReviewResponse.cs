namespace Catalog.Api.Contracts;

public sealed record ReviewResponse(
    Guid Id,
    Guid? BookId,
    string BookTitle,
    string? CoverUrl,
    string AuthorName,
    string Content,
    decimal Rating,
    IReadOnlyList<string> Quotes,
    IReadOnlyList<Guid> QuoteNoteIds,
    int LikesCount,
    bool IsLikedByMe,
    bool IsMine,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt);

public sealed record ReviewLookup(ReviewResponse? Review);
