using Carter;
using Catalog.Api.Contracts;
using Catalog.Api.Extensions;
using Catalog.Api.Services;
using FluentValidation;
using Microsoft.AspNetCore.Mvc;
using Shared.Extensions;

namespace Catalog.Api.Modules;

public sealed class ReadingModule : ICarterModule
{
    public void AddRoutes(IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/books").RequireAuthorization();

        group.MapGet("/continue-reading", GetContinueReadingAsync)
            .WithName("GetContinueReading");

        group.MapGet("/{id:guid}/progress", GetProgressAsync)
            .WithName("GetBookReadingProgress");

        group.MapPut("/{id:guid}/progress", PutProgressAsync)
            .WithName("PutBookReadingProgress");

        group.MapDelete("/{id:guid}/progress", DeleteProgressAsync)
            .WithName("DeleteBookReadingProgress");
    }

    private static async Task<IResult> GetContinueReadingAsync(
        ICatalogService catalogService,
        HttpContext httpContext,
        CancellationToken ct,
        [FromQuery] int limit = 6)
    {
        var userId = httpContext.User.GetUserId();
        var items = await catalogService.GetContinueReadingAsync(limit, userId, ct);

        return Results.Ok(items);
    }

    private static async Task<IResult> GetProgressAsync(
        Guid id,
        ICatalogService catalogService,
        HttpContext httpContext,
        CancellationToken ct)
    {
        var userId = httpContext.User.GetUserId();
        var result = await catalogService.GetReadingProgressAsync(id, userId, ct);

        return result.MapToResponseAsync(lookup =>
        {
            IResult response = lookup.Progress is null
                ? Results.NoContent()
                : Results.Ok(lookup.Progress);
            return response;
        });
    }

    private static async Task<IResult> PutProgressAsync(
        Guid id,
        PutReadingProgressRequest request,
        IValidator<PutReadingProgressRequest> validator,
        ICatalogService catalogService,
        HttpContext httpContext,
        CancellationToken ct)
    {
        var validationResult = await validator.ValidateAsync(request, ct);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var userId = httpContext.User.GetUserId();
        var result = await catalogService.PutReadingProgressAsync(id, request, userId, ct);

        return result.MapToResponseAsync(Results.Ok);
    }

    private static async Task<IResult> DeleteProgressAsync(
        Guid id,
        ICatalogService catalogService,
        HttpContext httpContext,
        CancellationToken ct)
    {
        var userId = httpContext.User.GetUserId();
        var result = await catalogService.DeleteReadingProgressAsync(id, userId, ct);

        return result.MapToResponseAsync(_ => Results.NoContent());
    }
}
