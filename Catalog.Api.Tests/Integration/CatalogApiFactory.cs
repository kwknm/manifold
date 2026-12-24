using Catalog.Api.Database;
using Catalog.Api.Database.Entities;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Npgsql;
using Shared.Clients;

namespace Catalog.Api.Tests.Integration;

public sealed class CatalogApiFactory : WebApplicationFactory<Program>
{
    private const string AdminEnv = "CATALOG_TEST_CONNECTION_STRING";
    private readonly string? _adminConnectionString;
    private readonly string? _databaseName;
    private readonly string? _connectionString;

    public FakeFilesClient FakeFiles { get; } = new();
    public FakeMetadataClient FakeMetadata { get; } = new();
    public bool IsEnabled { get; }
    public string ConnectionString => _connectionString ?? string.Empty;

    public CatalogApiFactory()
    {
        _adminConnectionString = Environment.GetEnvironmentVariable(AdminEnv);

        if (string.IsNullOrWhiteSpace(_adminConnectionString))
        {
            IsEnabled = false;
            return;
        }

        IsEnabled = true;
        _databaseName = $"catalog_test_{Guid.NewGuid():N}";

        using (var admin = new NpgsqlConnection(_adminConnectionString))
        {
            admin.Open();
            using var cmd = admin.CreateCommand();
            cmd.CommandText = $"CREATE DATABASE \"{_databaseName}\"";
            cmd.ExecuteNonQuery();
        }

        var builder = new NpgsqlConnectionStringBuilder(_adminConnectionString)
        {
            Database = _databaseName,
            Pooling = false
        };
        _connectionString = builder.ConnectionString;
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        if (!IsEnabled)
        {
            return;
        }

        var settings = new Dictionary<string, string?>
        {
            ["ConnectionStrings:catalog-db"] = _connectionString,
            ["Jwt:SecretKey"] = "integration-test-secret-key-1234567890abcdef",
            ["Jwt:Issuer"] = "BookTracking.Auth",
            ["Jwt:Audience"] = "BookTracking"
        };

        foreach (var (key, value) in settings)
        {
            if (value is not null)
            {
                builder.UseSetting(key, value);
            }
        }

        builder.ConfigureAppConfiguration((_, config) =>
        {
            config.AddInMemoryCollection(settings);
        });

        builder.ConfigureServices(services =>
        {
            services.RemoveAll<IFilesClient>();
            services.AddSingleton<IFilesClient>(FakeFiles);
            services.RemoveAll<IMetadataClient>();
            services.AddSingleton<IMetadataClient>(FakeMetadata);
        });
    }

    public async Task ResetAsync()
    {
        FakeMetadata.Reset();
        using var scope = Services.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<CatalogDbContext>();
        await context.Database.ExecuteSqlRawAsync(
            "TRUNCATE TABLE \"ReviewQuotes\", \"ReviewLikes\", \"Reviews\", \"Bookmarks\", \"BookNotes\", \"ReadingPlanDays\", \"ReadingPlans\", \"ReadingProgress\", \"Books\", \"Authors\", \"Tags\" CASCADE");
    }

    public async Task<Guid> SeedBookAsync(
        Guid userId,
        string title,
        string[]? authors = null,
        Guid? coverFileId = null,
        Guid? fileId = null,
        string? isbn = null,
        int? wordCount = null,
        bool wordCountIsEstimated = false,
        string? wordCountStatus = null)
    {
        using var scope = Services.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<CatalogDbContext>();

        var book = new Book
        {
            Id = Guid.NewGuid(),
            Title = title,
            Isbn = isbn,
            FileId = fileId ?? Guid.NewGuid(),
            CoverFileId = coverFileId,
            UserId = userId,
            WordCount = wordCount,
            WordCountIsEstimated = wordCountIsEstimated,
            WordCountStatus = wordCountStatus ??
                              (wordCount.HasValue ? "Ready" : "NotRequested"),
            WordCountAnalyzedAt = wordCount.HasValue ? DateTimeOffset.UtcNow : null,
            Authors = (authors ?? []).Select(name => new Author
            {
                Id = Guid.NewGuid(),
                FullName = name,
                NormalizedName = name.ToUpperInvariant(),
                UserId = userId
            }).ToList()
        };

        context.Books.Add(book);
        await context.SaveChangesAsync();
        return book.Id;
    }

    protected override void Dispose(bool disposing)
    {
        base.Dispose(disposing);

        if (!disposing || !IsEnabled || _databaseName is null || _adminConnectionString is null)
        {
            return;
        }

        NpgsqlConnection.ClearAllPools();

        using var admin = new NpgsqlConnection(_adminConnectionString);
        admin.Open();
        using var cmd = admin.CreateCommand();
        cmd.CommandText = $"DROP DATABASE IF EXISTS \"{_databaseName}\" WITH (FORCE)";
        cmd.ExecuteNonQuery();
    }
}
