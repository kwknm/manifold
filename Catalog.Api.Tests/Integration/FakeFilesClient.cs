using Grpc.Core;
using Microsoft.AspNetCore.Http;
using Shared.Clients;

namespace Catalog.Api.Tests.Integration;

public sealed class FakeFilesClient : IFilesClient
{
    private int _singlePresignCallCount;
    private int _batchPresignCallCount;

    public int SinglePresignCallCount => Volatile.Read(ref _singlePresignCallCount);
    public int BatchPresignCallCount => Volatile.Read(ref _batchPresignCallCount);
    public bool ThrowOnBatchPresign { get; set; }

    public Task<Guid> UploadBookAsync(IFormFile file, CancellationToken ct = default) =>
        Task.FromException<Guid>(new NotSupportedException());

    public Task<DownloadedFile> DownloadFileAsync(Guid fileId, CancellationToken ct = default) =>
        Task.FromException<DownloadedFile>(new NotSupportedException());

    public Task DeleteFileAsync(Guid fileId, CancellationToken ct = default) =>
        Task.CompletedTask;

    public Task<PresignedUrlResult> GetPresignedUrlAsync(Guid fileId, CancellationToken ct = default)
    {
        Interlocked.Increment(ref _singlePresignCallCount);
        return Task.FromResult(new PresignedUrlResult(
            "https://storage.example/book.epub",
            "book.epub",
            "application/epub+zip",
            7340032));
    }

    public Task<IReadOnlyDictionary<Guid, PresignedUrlResult>> GetPresignedUrlsAsync(
        IReadOnlyCollection<Guid> fileIds, CancellationToken ct = default)
    {
        Interlocked.Increment(ref _batchPresignCallCount);

        if (ThrowOnBatchPresign)
        {
            return Task.FromException<IReadOnlyDictionary<Guid, PresignedUrlResult>>(
                new RpcException(new Status(StatusCode.Unavailable, "Storage unavailable")));
        }

        var result = fileIds.ToDictionary(
            id => id,
            id => new PresignedUrlResult(
                $"https://storage.example/cover-{id}.jpg",
                "cover.jpg",
                "image/jpeg",
                123));

        return Task.FromResult<IReadOnlyDictionary<Guid, PresignedUrlResult>>(result);
    }
}
