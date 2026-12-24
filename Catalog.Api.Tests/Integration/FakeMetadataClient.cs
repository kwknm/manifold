using Grpc.Core;
using Shared.Clients;
using Shared.Protos;

namespace Catalog.Api.Tests.Integration;

public sealed class FakeMetadataClient : IMetadataClient
{
    private int _callCount;

    public int CallCount => Volatile.Read(ref _callCount);
    public Func<Guid, CancellationToken, Task<ReadingStatsResponse>>? OnGetReadingStats { get; set; }

    public void Reset()
    {
        Interlocked.Exchange(ref _callCount, 0);
        OnGetReadingStats = null;
    }

    public Task<MetadataResponse> FetchBookMetadataAsync(Guid fileId, string fileName, string contentType,
        CancellationToken ct = default) =>
        Task.FromException<MetadataResponse>(new NotSupportedException());

    public Task<ReadingStatsResponse> GetReadingStatsAsync(Guid fileId, CancellationToken ct = default)
    {
        Interlocked.Increment(ref _callCount);

        if (OnGetReadingStats is not null)
        {
            return OnGetReadingStats(fileId, ct);
        }

        return Task.FromResult(new ReadingStatsResponse
        {
            WordCount = 50000,
            WordCountIsEstimated = false
        });
    }

    public void Fail(Grpc.Core.StatusCode statusCode = Grpc.Core.StatusCode.Unavailable)
    {
        OnGetReadingStats = (_, _) => Task.FromException<ReadingStatsResponse>(
            new RpcException(new Status(statusCode, "metadata unavailable")));
    }

    public void Return(int wordCount, bool estimated = false)
    {
        OnGetReadingStats = (_, _) => Task.FromResult(new ReadingStatsResponse
        {
            WordCount = wordCount,
            WordCountIsEstimated = estimated
        });
    }
}
