namespace Catalog.Api.Contracts;

public sealed record CreateBookNoteRequest(
    string LocationType,
    int LocationVersion,
    string Location,
    string? Quote,
    string? Comment);
