using Amazon.S3;
using Amazon.S3.Model;
using Microsoft.Extensions.Options;
using Storage.Grpc.Options;
using Storage.Grpc.Services;

namespace Storage.Grpc.Bootstrap;

public sealed class StorageBootstrap(
    IServiceScopeFactory scopeFactory,
    IOptions<SeaweedOptions> options,
    ILogger<StorageBootstrap> logger)
{
    private static readonly TimeSpan[] RetryDelays =
    [
        TimeSpan.FromSeconds(1),
        TimeSpan.FromSeconds(2),
        TimeSpan.FromSeconds(4),
        TimeSpan.FromSeconds(8),
        TimeSpan.FromSeconds(10),
        TimeSpan.FromSeconds(10),
        TimeSpan.FromSeconds(10),
        TimeSpan.FromSeconds(10)
    ];

    private readonly SeaweedOptions _options = options.Value;

    public async Task RunAsync(CancellationToken ct)
    {
        Exception? lastError = null;

        foreach (var delay in RetryDelays)
        {
            try
            {
                await ProvisionAsync(ct);
                return;
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                throw;
            }
            catch (Exception ex)
            {
                lastError = ex;
                logger.LogWarning(
                    "Storage bootstrap attempt failed; retrying in {DelaySeconds}s", delay.TotalSeconds);

                await Task.Delay(delay, ct);
            }
        }

        logger.LogError(lastError, "Storage bootstrap failed after all retry attempts");

        throw new InvalidOperationException("Failed to provision storage buckets and CORS configuration.", lastError);
    }

    private async Task ProvisionAsync(CancellationToken ct)
    {
        using var scope = scopeFactory.CreateScope();
        var client = scope.ServiceProvider.GetRequiredService<IAmazonS3>();

        var booksBucket = _options.BooksBucketName;
        var coversBucket = _options.CoversBucketName;

        await BucketProvisioner.EnsureBucketExistsAsync(client, booksBucket, ct);
        await BucketProvisioner.EnsureBucketExistsAsync(client, coversBucket, ct);

        await client.PutCORSConfigurationAsync(new PutCORSConfigurationRequest
        {
            BucketName = booksBucket,
            Configuration = new CORSConfiguration
            {
                Rules =
                [
                    new CORSRule
                    {
                        AllowedOrigins = _options.CorsAllowedOrigins.ToList(),
                        AllowedMethods = ["GET", "HEAD"],
                        AllowedHeaders = ["Range", "Content-Type"],
                        ExposeHeaders = ["Content-Length", "ETag"],
                        MaxAgeSeconds = 3600
                    }
                ]
            }
        }, ct);

        logger.LogInformation("Storage buckets and CORS configuration provisioned");
    }
}
