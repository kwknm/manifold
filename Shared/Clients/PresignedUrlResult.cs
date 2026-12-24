namespace Shared.Clients;

public sealed record PresignedUrlResult(string Url, string FileName, string ContentType, long SizeBytes);
