using Carter;
using Catalog.Api.Contracts;
using Catalog.Api.Services;
using ErrorOr;
using FluentValidation;
using Microsoft.AspNetCore.Mvc;
using Shared.Extensions;

namespace Catalog.Api.Modules;

public sealed class BookmarkModule : ICarterModule
{
    public void AddRoutes(IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/books/{bookId:guid}").RequireAuthorization();

        group.MapGet("/bookmarks", GetAllAsync)
            .WithName("GetBookBookmarks");

        group.MapPost("/bookmarks", CreateAsync)
            .WithName("CreateBookBookmark");

        group.MapDelete("/bookmarks/{bookmarkId:guid}", DeleteAsync)
            .WithName("DeleteBookBookmark");
    }

    private static async Task<IResult> GetAllAsync(
        Guid bookId,
        IBookmarkService bookmarkService,
        HttpContext httpContext,
        CancellationToken ct)
    {
        var userId = httpContext.User.GetUserId();
        var result = await bookmarkService.GetAllAsync(bookId, userId, ct);

        return MapResult(result, Results.Ok);
    }

    private static async Task<IResult> CreateAsync(
        Guid bookId,
        CreateBookmarkRequest request,
        IValidator<CreateBookmarkRequest> validator,
        IBookmarkService bookmarkService,
        HttpContext httpContext,
        CancellationToken ct)
    {
        var validation = await validator.ValidateAsync(request, ct);
        if (!validation.IsValid)
        {
            return Results.ValidationProblem(validation.ToDictionary());
        }

        var userId = httpContext.User.GetUserId();
        var result = await bookmarkService.CreateAsync(bookId, request, userId, ct);

        return MapResult(result, created => created.Created
            ? Results.Created($"/books/{bookId}/bookmarks/{created.Bookmark.Id}", created.Bookmark)
            : Results.Ok(created.Bookmark));
    }

    private static async Task<IResult> DeleteAsync(
        Guid bookId,
        Guid bookmarkId,
        IBookmarkService bookmarkService,
        HttpContext httpContext,
        CancellationToken ct)
    {
        var userId = httpContext.User.GetUserId();
        var result = await bookmarkService.DeleteAsync(bookId, bookmarkId, userId, ct);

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
