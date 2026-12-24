using Carter;
using Catalog.Api.Contracts;
using Catalog.Api.Services;
using ErrorOr;
using FluentValidation;
using Microsoft.AspNetCore.Mvc;
using Shared.Extensions;

namespace Catalog.Api.Modules;

public sealed class ReadingPlanModule : ICarterModule
{
    public void AddRoutes(IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/books").RequireAuthorization();

        group.MapGet("/plans/today", GetTodayPlansAsync)
            .WithName("GetTodayReadingPlans");

        group.MapGet("/{bookId:guid}/reading-volume", GetReadingVolumeAsync)
            .WithName("GetReadingVolume");

        group.MapPost("/{bookId:guid}/plan/preview", PreviewAsync)
            .WithName("PreviewReadingPlan");

        group.MapPut("/{bookId:guid}/plan", PutPlanAsync)
            .WithName("PutReadingPlan");

        group.MapGet("/{bookId:guid}/plan", GetPlanAsync)
            .WithName("GetReadingPlan");

        group.MapPost("/{bookId:guid}/plan/recalculate", RecalculateAsync)
            .WithName("RecalculateReadingPlan");

        group.MapDelete("/{bookId:guid}/plan", DeletePlanAsync)
            .WithName("DeleteReadingPlan");
    }

    private static async Task<IResult> GetTodayPlansAsync(
        IReadingPlanService planService,
        HttpContext httpContext,
        CancellationToken ct)
    {
        var userId = httpContext.User.GetUserId();
        var result = await planService.GetTodayAsync(userId, ct);

        return MapResult(result, Results.Ok);
    }

    private static async Task<IResult> GetReadingVolumeAsync(
        Guid bookId,
        IReadingVolumeService volumeService,
        HttpContext httpContext,
        CancellationToken ct)
    {
        var userId = httpContext.User.GetUserId();
        var result = await volumeService.GetReadingVolumeAsync(bookId, userId, ct);

        return MapResult(result, Results.Ok);
    }

    private static async Task<IResult> PreviewAsync(
        Guid bookId,
        ReadingPlanRequest request,
        IValidator<ReadingPlanRequest> validator,
        IReadingPlanService planService,
        HttpContext httpContext,
        CancellationToken ct)
    {
        var validation = await validator.ValidateAsync(request, ct);
        if (!validation.IsValid)
        {
            return Results.ValidationProblem(validation.ToDictionary());
        }

        var userId = httpContext.User.GetUserId();
        var result = await planService.PreviewAsync(bookId, request, userId, ct);

        return MapResult(result, Results.Ok);
    }

    private static async Task<IResult> PutPlanAsync(
        Guid bookId,
        ReadingPlanRequest request,
        IValidator<ReadingPlanRequest> validator,
        IReadingPlanService planService,
        HttpContext httpContext,
        CancellationToken ct)
    {
        var validation = await validator.ValidateAsync(request, ct);
        if (!validation.IsValid)
        {
            return Results.ValidationProblem(validation.ToDictionary());
        }

        var userId = httpContext.User.GetUserId();
        var result = await planService.PutAsync(bookId, request, userId, ct);

        return MapResult(result, Results.Ok);
    }

    private static async Task<IResult> GetPlanAsync(
        Guid bookId,
        IReadingPlanService planService,
        HttpContext httpContext,
        CancellationToken ct)
    {
        var userId = httpContext.User.GetUserId();
        var result = await planService.GetAsync(bookId, userId, ct);

        return MapResult(result, lookup => lookup.Plan is null
            ? Results.NoContent()
            : Results.Ok(lookup.Plan));
    }

    private static async Task<IResult> RecalculateAsync(
        Guid bookId,
        IReadingPlanService planService,
        HttpContext httpContext,
        CancellationToken ct)
    {
        var userId = httpContext.User.GetUserId();
        var result = await planService.RecalculateAsync(bookId, userId, ct);

        return MapResult(result, Results.Ok);
    }

    private static async Task<IResult> DeletePlanAsync(
        Guid bookId,
        IReadingPlanService planService,
        HttpContext httpContext,
        CancellationToken ct)
    {
        var userId = httpContext.User.GetUserId();
        var result = await planService.DeleteAsync(bookId, userId, ct);

        return MapResult(result, _ => Results.NoContent());
    }

    private static IResult MapResult<T>(ErrorOr<T> result, Func<T, IResult> onSuccess)
    {
        return result.Match(
            onSuccess,
            errors => ToProblem(errors[0]));
    }

    private static IResult ToProblem(Error error)
    {
        var statusCode = error.Type switch
        {
            ErrorType.Conflict => StatusCodes.Status409Conflict,
            ErrorType.Unauthorized => StatusCodes.Status401Unauthorized,
            ErrorType.Forbidden => StatusCodes.Status403Forbidden,
            ErrorType.NotFound => StatusCodes.Status404NotFound,
            ErrorType.Validation => StatusCodes.Status400BadRequest,
            _ => StatusCodes.Status500InternalServerError
        };

        var extensions = new Dictionary<string, object?>();

        if (!string.IsNullOrWhiteSpace(error.Code))
        {
            extensions["code"] = error.Code;
        }

        if (error.Metadata is not null)
        {
            foreach (var (key, value) in error.Metadata)
            {
                if (key == "httpStatus" && value is not null)
                {
                    statusCode = Convert.ToInt32(value);
                    continue;
                }

                extensions[key] = value;
            }
        }

        return Results.Problem(
            title: error.Code,
            detail: error.Description,
            statusCode: statusCode,
            extensions: extensions);
    }
}
