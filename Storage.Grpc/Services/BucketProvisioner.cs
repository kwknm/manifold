using Amazon.S3;
using Amazon.S3.Util;

namespace Storage.Grpc.Services;

internal static class BucketProvisioner
{
    public static async Task EnsureBucketExistsAsync(IAmazonS3 client, string bucketName, CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();

        var bucketExists = await AmazonS3Util.DoesS3BucketExistV2Async(client, bucketName);

        if (bucketExists)
        {
            return;
        }

        try
        {
            await client.PutBucketAsync(new Amazon.S3.Model.PutBucketRequest
            {
                BucketName = bucketName
            }, ct);
        }
        catch (AmazonS3Exception ex) when (ex.ErrorCode is "BucketAlreadyOwnedByYou" or "BucketAlreadyExists")
        {
            // Another caller created the bucket between the existence check and the put.
        }
    }
}
