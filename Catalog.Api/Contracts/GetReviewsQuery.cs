namespace Catalog.Api.Contracts;

public sealed record GetReviewsQuery
{
    public int? Page { get; init; } = 1;
    public int? PageSize { get; init; } = 20;
}
