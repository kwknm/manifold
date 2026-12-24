namespace Catalog.Api.Contracts;

public sealed record CreateBookmarkRequest(string LocationType, int LocationVersion, string Location);
