using System.Security.Claims;
using Carter;
using Catalog.Api.Contracts;
using Catalog.Api.Services;
using ErrorOr;
using FluentValidation;
using Microsoft.AspNetCore.Mvc;
using Shared.Extensions;

namespace Catalog.Api.Modules;

public sealed class ReviewModule : ICarterModule
{
    public void AddRoutes(IEndpointRouteBuilder app)
    {
        var reviewsGroup = app.MapGroup("/reviews").RequireAuthorization();
        var booksGroup = app.MapGroup("/books").RequireAuthorization();

        reviewsGroup.MapGet("/", GetReviewsAsync)
            .WithName("GetReviews");

        reviewsGroup.MapPut("/{reviewId:guid}", UpdateReviewAsync)
            .WithName("UpdateReview");

        reviewsGroup.MapDelete("/{reviewId:guid}", DeleteReviewAsync)
            .WithName("DeleteReview");

        reviewsGroup.MapPut("/{reviewId:guid}/like", LikeReviewAsync)
            .WithName("LikeReview");

        reviewsGroup.MapDelete("/{reviewId:guid}/like", UnlikeReviewAsync)
            .WithName("UnlikeReview");

        booksGroup.MapGet("/{bookId:guid}/review", GetBookReviewAsync)
            .WithName("GetBookReview");

        booksGroup.MapPost("/{bookId:guid}/review", CreateReviewAsync)
            .WithName("CreateBookReview");
    }

    private static async Task<IResult> GetReviewsAsync(
        [AsParameters] GetReviewsQuery query,
        IReviewService reviewService,
        HttpContext httpContext,
        CancellationToken ct)
    {
        var userId = httpContext.User.GetUserId();
        var result = await reviewService.GetPublicAsync(query, userId, ct);

        return Results.Ok(result);
    }

    private static async Task<IResult> GetBookReviewAsync(
        Guid bookId,
        IReviewService reviewService,
        HttpContext httpContext,
        CancellationToken ct)
    {
        var userId = httpContext.User.GetUserId();
        var result = await reviewService.GetOwnForBookAsync(bookId, userId, ct);

        return MapResult(result, lookup => lookup.Review is null
            ? Results.NoContent()
            : Results.Ok(lookup.Review));
    }

    private static async Task<IResult> CreateReviewAsync(
        Guid bookId,
        CreateReviewRequest request,
        IValidator<CreateReviewRequest> validator,
        IReviewService reviewService,
        HttpContext httpContext,
        CancellationToken ct)
    {
        var validation = await validator.ValidateAsync(request, ct);
        if (!validation.IsValid)
        {
            return Results.ValidationProblem(validation.ToDictionary());
        }

        var userId = httpContext.User.GetUserId();
        var authorUserName = httpContext.User.FindFirstValue(ClaimTypes.Name)
                             ?? httpContext.User.FindFirstValue("unique_name");
        var result = await reviewService.CreateAsync(bookId, request, userId, authorUserName, ct);

        return MapResult(result, review =>
            Results.Created($"/reviews/{review.Id}", review));
    }

    private static async Task<IResult> UpdateReviewAsync(
        Guid reviewId,
        UpdateReviewRequest request,
        IValidator<UpdateReviewRequest> validator,
        IReviewService reviewService,
        HttpContext httpContext,
        CancellationToken ct)
    {
        var validation = await validator.ValidateAsync(request, ct);
        if (!validation.IsValid)
        {
            return Results.ValidationProblem(validation.ToDictionary());
        }

        var userId = httpContext.User.GetUserId();
        var result = await reviewService.UpdateAsync(reviewId, request, userId, ct);

        return MapResult(result, Results.Ok);
    }

    private static async Task<IResult> DeleteReviewAsync(
        Guid reviewId,
        IReviewService reviewService,
        HttpContext httpContext,
        CancellationToken ct)
    {
        var userId = httpContext.User.GetUserId();
        var result = await reviewService.DeleteAsync(reviewId, userId, ct);

        return MapResult(result, _ => Results.NoContent());
    }

    private static async Task<IResult> LikeReviewAsync(
        Guid reviewId,
        IReviewService reviewService,
        HttpContext httpContext,
        CancellationToken ct)
    {
        var userId = httpContext.User.GetUserId();
        var result = await reviewService.SetLikeAsync(reviewId, true, userId, ct);

        return MapResult(result, Results.Ok);
    }

    private static async Task<IResult> UnlikeReviewAsync(
        Guid reviewId,
        IReviewService reviewService,
        HttpContext httpContext,
        CancellationToken ct)
    {
        var userId = httpContext.User.GetUserId();
        var result = await reviewService.SetLikeAsync(reviewId, false, userId, ct);

        return MapResult(result, Results.Ok);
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
