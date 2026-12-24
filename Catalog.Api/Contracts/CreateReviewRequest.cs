namespace Catalog.Api.Contracts;

public sealed record CreateReviewRequest(
    string Content,
    decimal Rating,
    IReadOnlyList<Guid>? QuoteNoteIds = null);
