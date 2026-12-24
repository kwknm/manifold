namespace Catalog.Api.Contracts;

public sealed record UpdateReviewRequest(
    string Content,
    decimal Rating,
    IReadOnlyList<Guid>? QuoteNoteIds = null);
