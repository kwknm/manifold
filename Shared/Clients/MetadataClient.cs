using Shared.Protos;

namespace Shared.Clients;

public class MetadataClient(Shared.Protos.Metadata.MetadataClient client) : IMetadataClient
{
    public async Task<MetadataResponse> FetchBookMetadataAsync(Guid fileId, string fileName, string contentType, CancellationToken ct = default)
    {
        var request = new MetadataRequest
        {
            FileId = fileId.ToString(),
            FileName = fileName,
            ContentType = contentType
        };

        return await client.FetchBookMetadataAsync(request, cancellationToken: ct);
    }

    public async Task<ReadingStatsResponse> GetReadingStatsAsync(Guid fileId, CancellationToken ct = default)
    {
        var request = new ReadingStatsRequest { FileId = fileId.ToString() };
        return await client.GetReadingStatsAsync(request, cancellationToken: ct);
    }
}