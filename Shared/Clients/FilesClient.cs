using Shared.Protos;
using Grpc.Core;
using Microsoft.AspNetCore.Http;

namespace Shared.Clients;

public class FilesClient(Files.FilesClient client) : IFilesClient
{
    public async Task<Guid> UploadBookAsync(IFormFile file, CancellationToken ct = default)
    {
        const int bufferSize = 32 * 1024;

        using var call = client.UploadBook(cancellationToken: ct);
        await using var stream = file.OpenReadStream();

        var buffer = new byte[bufferSize];
        int read;
        var first = true;

        while ((read = await stream.ReadAsync(buffer, ct)) > 0)
        {
            var chunk = new FileChunk
            {
                Data = Google.Protobuf.ByteString.CopyFrom(buffer, 0, read)
            };

            if (first)
            {
                chunk.FileName = file.FileName;
                chunk.ContentType = file.ContentType;
                chunk.TotalSize = file.Length;
                first = false;
            }

            await call.RequestStream.WriteAsync(chunk, ct);
        }

        await call.RequestStream.CompleteAsync();
        var response = await call.ResponseAsync;
        return new Guid(response.FileId);
    }

    public async Task<DownloadedFile> DownloadFileAsync(Guid fileId, CancellationToken ct = default)
    {
        using var call = client.DownloadFile(new DownloadRequest { FileId = fileId.ToString() }, cancellationToken: ct);

        // A book is up to UploadLimits.MaxBookFileSizeBytes, so the payload is spooled to a
        // temp file and capped while it is received instead of growing an in-memory buffer.
        var spool = SpoolFile.Create();

        try
        {
            var fileName = string.Empty;
            var contentType = ContentType.DEFAULT.ToValue();
            var totalSize = 0L;
            var first = true;
            long receivedBytes = 0;

            await foreach (var chunk in call.ResponseStream.ReadAllAsync(ct))
            {
                if (first)
                {
                    fileName = chunk.FileName;
                    if (!string.IsNullOrEmpty(chunk.ContentType))
                    {
                        contentType = chunk.ContentType;
                    }

                    totalSize = chunk.TotalSize;
                    first = false;
                }

                if (chunk.Data is not null)
                {
                    receivedBytes += chunk.Data.Length;

                    if (receivedBytes > UploadLimits.MaxBookFileSizeBytes)
                    {
                        throw new RpcException(new Status(
                            StatusCode.ResourceExhausted,
                            $"File exceeds the maximum allowed size of {UploadLimits.MaxBookFileSizeBytes} bytes."));
                    }

                    await spool.WriteAsync(chunk.Data.Memory, ct);
                }
            }

            spool.Position = 0;

            return new DownloadedFile(spool, fileName, contentType, totalSize);
        }
        catch
        {
            await spool.DisposeAsync();
            throw;
        }
    }

    public async Task DeleteFileAsync(Guid fileId, CancellationToken ct = default)
    {
        await client.DeleteFileAsync(new DeleteRequest { FileId = fileId.ToString() }, cancellationToken: ct);
    }

    public async Task<PresignedUrlResult> GetPresignedUrlAsync(Guid fileId, CancellationToken ct = default)
    {
        var response = await client.GetPresignedUrlAsync(new PresignedUrlRequest { FileId = fileId.ToString() },
            cancellationToken: ct);

        return new PresignedUrlResult(response.Url, response.FileName, response.ContentType, response.SizeBytes);
    }

    public async Task<IReadOnlyDictionary<Guid, PresignedUrlResult>> GetPresignedUrlsAsync(
        IReadOnlyCollection<Guid> fileIds, CancellationToken ct = default)
    {
        if (fileIds.Count == 0)
        {
            return new Dictionary<Guid, PresignedUrlResult>();
        }

        var request = new PresignedUrlsRequest
        {
            FileIds = { fileIds.Select(id => id.ToString()) }
        };

        var response = await client.GetPresignedUrlsAsync(request, cancellationToken: ct);

        return response.Urls.ToDictionary(
            pair => Guid.Parse(pair.Key),
            pair => new PresignedUrlResult(pair.Value.Url, pair.Value.FileName, pair.Value.ContentType, pair.Value.SizeBytes));
    }
}
