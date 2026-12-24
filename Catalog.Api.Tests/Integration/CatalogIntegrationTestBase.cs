using System.IdentityModel.Tokens.Jwt;
using System.Net.Http.Headers;
using System.Security.Claims;
using System.Text;
using System.Text.Json;
using Catalog.Api.Database;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.IdentityModel.Tokens;
using Npgsql;

namespace Catalog.Api.Tests.Integration;

[CollectionDefinition("CatalogIntegration", DisableParallelization = true)]
public sealed class CatalogIntegrationCollection : ICollectionFixture<CatalogApiFactory>;

[Collection("CatalogIntegration")]
public abstract class CatalogIntegrationTestBase(CatalogApiFactory factory) : IAsyncLifetime
{
    protected CatalogApiFactory Factory { get; } = factory;

    public async Task InitializeAsync()
    {
        if (Factory.IsEnabled)
        {
            await Factory.ResetAsync();
        }
    }

    public Task DisposeAsync() => Task.CompletedTask;

    protected HttpClient CreateClientFor(Guid userId, string? userName = null)
    {
        var client = Factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue(
            "Bearer", CreateToken(userId, userName));
        return client;
    }

    private static string CreateToken(Guid userId, string? userName = null)
    {
        var key = new SymmetricSecurityKey(
            Encoding.UTF8.GetBytes("integration-test-secret-key-1234567890abcdef"));
        var credentials = new SigningCredentials(key, SecurityAlgorithms.HmacSha256);
        var token = new JwtSecurityToken(
            issuer: "BookTracking.Auth",
            audience: "BookTracking",
            claims:
            [
                new Claim(ClaimTypes.NameIdentifier, userId.ToString()),
                new Claim(ClaimTypes.Name, userName ?? $"user_{userId.ToString("N")[..10]}")
            ],
            expires: DateTime.UtcNow.AddMinutes(5),
            signingCredentials: credentials);

        return new JwtSecurityTokenHandler().WriteToken(token);
    }

    protected static StringContent JsonBody(object value) =>
        new(JsonSerializer.Serialize(value), Encoding.UTF8, "application/json");

    protected static StringContent ProgressBody(
        string locationType = "epub",
        int locationVersion = 1,
        string location = "{\"type\":\"epub\",\"cfi\":\"epubcfi(/6/2!/4/2)\"}",
        decimal? percent = 42.5m,
        string status = "reading") =>
        JsonBody(new { locationType, locationVersion, location, percent, status });

    protected static async Task<JsonElement> ReadJsonAsync(HttpResponseMessage response)
    {
        using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return doc.RootElement.Clone();
    }

    protected async Task<int> ProgressRowCountAsync(Guid? userId = null, Guid? bookId = null)
    {
        using var scope = Factory.Services.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<CatalogDbContext>();
        var query = context.ReadingProgresses.AsNoTracking().AsQueryable();

        if (userId.HasValue)
        {
            query = query.Where(row => row.UserId == userId.Value);
        }

        if (bookId.HasValue)
        {
            query = query.Where(row => row.BookId == bookId.Value);
        }

        return await query.CountAsync();
    }

    protected async Task SetUpdatedAtAsync(Guid userId, Guid bookId, DateTimeOffset updatedAt)
    {
        using var scope = Factory.Services.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<CatalogDbContext>();
        var row = await context.ReadingProgresses
            .SingleAsync(progress => progress.UserId == userId && progress.BookId == bookId);
        row.UpdatedAt = updatedAt;
        await context.SaveChangesAsync();
    }

    protected async Task<(decimal Percent, string Status, string Location, DateTimeOffset UpdatedAt)?> GetStoredProgressAsync(
        Guid userId, Guid bookId)
    {
        using var scope = Factory.Services.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<CatalogDbContext>();
        var row = await context.ReadingProgresses
            .AsNoTracking()
            .SingleOrDefaultAsync(progress => progress.UserId == userId && progress.BookId == bookId);

        return row is null
            ? null
            : (row.Percent, row.Status, row.Location, row.UpdatedAt);
    }
}
