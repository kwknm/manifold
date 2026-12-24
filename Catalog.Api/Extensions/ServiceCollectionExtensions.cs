using Carter;
using FluentValidation;
using Microsoft.AspNetCore.Http.Features;
using Shared;
using Shared.Clients;
using Catalog.Api.Database;
using Catalog.Api.Options;
using Catalog.Api.Services;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Shared.Extensions;
using Shared.Protos;

namespace Catalog.Api.Extensions;

public static class ServiceCollectionExtensions
{
    public static WebApplicationBuilder AddServices(this WebApplicationBuilder builder)
    {
        // Default Kestrel/form limits are 30 MB, which contradicts the 100 MB
        // upload limit enforced by AddBookRequestValidator.
        builder.WebHost.ConfigureKestrel(options =>
            options.Limits.MaxRequestBodySize = UploadLimits.MaxRequestSizeBytes);

        builder.Services.Configure<FormOptions>(options =>
            options.MultipartBodyLengthLimit = UploadLimits.MaxRequestSizeBytes);

        builder.Services.AddProblemDetails();
        builder.Services.AddOpenApi();
        builder.Services.AddCarter();

        builder.Services.AddValidatorsFromAssembly(typeof(ServiceCollectionExtensions).Assembly);

        builder.Services.RegisterJwtOptions();
        builder.Services.AddFrontendCors(builder.Configuration);
        builder.Services.AddJwtAuthentication(builder.Configuration);
        builder.Services.AddAuthorization();

        builder.Services.AddGrpcClient<Files.FilesClient>(o => { o.Address = new Uri("http://storage"); });
        builder.Services.AddGrpcClient<Metadata.MetadataClient>(o => { o.Address = new Uri("http://bookmetadata"); });
        builder.Services.AddScoped<IFilesClient, FilesClient>();
        builder.Services.AddScoped<IMetadataClient, MetadataClient>();
        builder.Services.AddScoped<ICatalogService, CatalogService>();
        builder.Services.AddScoped<ITagService, TagService>();
        builder.Services.AddScoped<IReadingVolumeService, ReadingVolumeService>();
        builder.Services.AddScoped<IReadingPlanService, ReadingPlanService>();
        builder.Services.AddScoped<IBookmarkService, BookmarkService>();
        builder.Services.AddScoped<IBookNoteService, BookNoteService>();
        builder.Services.AddScoped<IReviewService, ReviewService>();

        builder.Services.Configure<ReadingVolumeOptions>(
            builder.Configuration.GetSection(ReadingVolumeOptions.SectionName));
        builder.Services.TryAddSingleton(TimeProvider.System);
        builder.Services.AddSingleton<ReadingVolumeWorker>();
        builder.Services.AddSingleton<IReadingVolumeWorker>(sp => sp.GetRequiredService<ReadingVolumeWorker>());
        builder.Services.AddHostedService(sp => sp.GetRequiredService<ReadingVolumeWorker>());

        builder.AddNpgsqlDbContext<CatalogDbContext>(connectionName: "catalog-db", null,
            options => { options.EnableDetailedErrors(); });

        return builder;
    }
}