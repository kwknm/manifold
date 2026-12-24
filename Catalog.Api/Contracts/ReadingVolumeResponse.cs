namespace Catalog.Api.Contracts;

public sealed record ReadingVolumeResponse(
    string State,
    int? WordCount,
    bool WordCountIsEstimated,
    int? RetryAfterSeconds);
