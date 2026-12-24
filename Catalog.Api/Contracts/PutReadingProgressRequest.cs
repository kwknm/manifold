namespace Catalog.Api.Contracts;

public sealed record PutReadingProgressRequest(
    string LocationType,
    int LocationVersion,
    string Location,
    decimal? Percent,
    string Status);
