namespace Catalog.Api.Contracts;

public sealed record BookFileResponse(string Url, string FileName, string ContentType, long SizeBytes);
