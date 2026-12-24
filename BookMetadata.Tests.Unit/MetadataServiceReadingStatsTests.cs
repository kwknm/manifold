using BookMetadata.Grpc.Services;
using BookMetadata.Tests.Unit.TestData;
using Google.Protobuf;
using Grpc.Core;
using GrpcMetadata = Grpc.Core.Metadata;
using Microsoft.Extensions.Logging.Abstractions;
using Shared.Protos;

namespace BookMetadata.Tests.Unit;

public class MetadataServiceReadingStatsTests
{
    [Fact]
    public async Task GetReadingStats_FormatMismatch_ReturnsInvalidArgument_AndDoesNotReadRest()
    {
        var stream = new FakeChunkStream(
        [
            new FileChunk
            {
                FileName = "book.epub",
                ContentType = "application/pdf",
                TotalSize = 10,
                Data = ByteString.CopyFromUtf8("PK")
            },
            new FileChunk { Data = ByteString.CopyFromUtf8("rest") }
        ]);
        var service = CreateService(stream);

        var exception = await Assert.ThrowsAsync<RpcException>(() =>
            service.GetReadingStats(
                new ReadingStatsRequest { FileId = Guid.NewGuid().ToString() },
                new FakeServerCallContext()));

        Assert.Equal(StatusCode.InvalidArgument, exception.StatusCode);
        Assert.Equal(1, stream.MoveNextCalls);
    }

    [Fact]
    public async Task GetReadingStats_MissingMetadata_ReturnsInvalidArgument()
    {
        var stream = new FakeChunkStream(
        [
            new FileChunk { Data = ByteString.CopyFromUtf8("data") }
        ]);
        var service = CreateService(stream);

        var exception = await Assert.ThrowsAsync<RpcException>(() =>
            service.GetReadingStats(
                new ReadingStatsRequest { FileId = Guid.NewGuid().ToString() },
                new FakeServerCallContext()));

        Assert.Equal(StatusCode.InvalidArgument, exception.StatusCode);
        Assert.Equal(1, stream.MoveNextCalls);
    }

    [Fact]
    public async Task GetReadingStats_Pdf_ReturnsEstimatedWordCount()
    {
        using var pdfStream = PdfBuilder.Create("Book", "Author");
        using var pdfBuffer = new MemoryStream();
        pdfStream.CopyTo(pdfBuffer);
        var pdf = pdfBuffer.ToArray();
        var stream = new FakeChunkStream(
        [
            new FileChunk
            {
                FileName = "book.pdf",
                ContentType = "application/pdf",
                TotalSize = pdf.Length,
                Data = ByteString.CopyFrom(pdf)
            }
        ]);
        var service = CreateService(stream);

        var response = await service.GetReadingStats(
            new ReadingStatsRequest { FileId = Guid.NewGuid().ToString() },
            new FakeServerCallContext());

        Assert.Equal(250, response.WordCount);
        Assert.True(response.WordCountIsEstimated);
    }

    private static MetadataService CreateService(FakeChunkStream stream)
    {
        return new MetadataService(
            NullLogger<MetadataService>.Instance,
            new FakeFilesClient(stream),
            new ParserConcurrencyLimiter());
    }

    private sealed class FakeFilesClient(FakeChunkStream stream) : Files.FilesClient
    {
        public override AsyncServerStreamingCall<FileChunk> DownloadFile(
            DownloadRequest request, CallOptions options)
        {
            return new AsyncServerStreamingCall<FileChunk>(
                stream,
                Task.FromResult(new GrpcMetadata()),
                () => Status.DefaultSuccess,
                () => new GrpcMetadata(),
                () => { });
        }
    }

    private sealed class FakeChunkStream(IReadOnlyList<FileChunk> chunks) : IAsyncStreamReader<FileChunk>
    {
        private int _next = -1;

        public int MoveNextCalls { get; private set; }
        public FileChunk Current => chunks[_next];

        public Task<bool> MoveNext(CancellationToken cancellationToken)
        {
            MoveNextCalls++;
            cancellationToken.ThrowIfCancellationRequested();
            _next++;

            if (_next >= chunks.Count)
            {
                _next = chunks.Count - 1;
                return Task.FromResult(false);
            }

            return Task.FromResult(true);
        }
    }

    private sealed class FakeServerCallContext : ServerCallContext
    {
        protected override string MethodCore => "/Metadata/GetReadingStats";
        protected override string HostCore => "localhost";
        protected override string PeerCore => "ipv4:127.0.0.1";
        protected override DateTime DeadlineCore => DateTime.MaxValue;
        protected override GrpcMetadata RequestHeadersCore => new();
        protected override CancellationToken CancellationTokenCore => CancellationToken.None;
        protected override AuthContext AuthContextCore => new(string.Empty, new Dictionary<string, List<AuthProperty>>());
        protected override Status StatusCore { get; set; } = Status.DefaultSuccess;
        protected override WriteOptions? WriteOptionsCore { get; set; }
        protected override GrpcMetadata ResponseTrailersCore => new();
        protected override ContextPropagationToken CreatePropagationTokenCore(ContextPropagationOptions? options) => throw new NotSupportedException();
        protected override Task WriteResponseHeadersAsyncCore(GrpcMetadata responseHeaders) => Task.CompletedTask;
    }
}
