using Carter;
using Catalog.Api.Contracts;
using Catalog.Api.Services;
using ErrorOr;
using FluentValidation;
using Microsoft.AspNetCore.Mvc;
using Shared.Extensions;

namespace Catalog.Api.Modules;

public sealed class BookNoteModule : ICarterModule
{
    public void AddRoutes(IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/books/{bookId:guid}").RequireAuthorization();

        group.MapGet("/notes", GetAllAsync)
            .WithName("GetBookNotes");

        group.MapPost("/notes", CreateAsync)
            .WithName("CreateBookNote");

        group.MapPut("/notes/{noteId:guid}", UpdateAsync)
            .WithName("UpdateBookNote");

        group.MapDelete("/notes/{noteId:guid}", DeleteAsync)
            .WithName("DeleteBookNote");
    }

    private static async Task<IResult> GetAllAsync(
        Guid bookId,
        IBookNoteService noteService,
        HttpContext httpContext,
        CancellationToken ct)
    {
        var userId = httpContext.User.GetUserId();
        var result = await noteService.GetAllAsync(bookId, userId, ct);

        return MapResult(result, Results.Ok);
    }

    private static async Task<IResult> CreateAsync(
        Guid bookId,
        CreateBookNoteRequest request,
        IValidator<CreateBookNoteRequest> validator,
        IBookNoteService noteService,
        HttpContext httpContext,
        CancellationToken ct)
    {
        var validation = await validator.ValidateAsync(request, ct);
        if (!validation.IsValid)
        {
            return Results.ValidationProblem(validation.ToDictionary());
        }

        var userId = httpContext.User.GetUserId();
        var result = await noteService.CreateAsync(bookId, request, userId, ct);

        return MapResult(result, note =>
            Results.Created($"/books/{bookId}/notes/{note.Id}", note));
    }

    private static async Task<IResult> UpdateAsync(
        Guid bookId,
        Guid noteId,
        UpdateBookNoteRequest request,
        IValidator<UpdateBookNoteRequest> validator,
        IBookNoteService noteService,
        HttpContext httpContext,
        CancellationToken ct)
    {
        var validation = await validator.ValidateAsync(request, ct);
        if (!validation.IsValid)
        {
            return Results.ValidationProblem(validation.ToDictionary());
        }

        var userId = httpContext.User.GetUserId();
        var result = await noteService.UpdateAsync(bookId, noteId, request, userId, ct);

        return MapResult(result, Results.Ok);
    }

    private static async Task<IResult> DeleteAsync(
        Guid bookId,
        Guid noteId,
        IBookNoteService noteService,
        HttpContext httpContext,
        CancellationToken ct)
    {
        var userId = httpContext.User.GetUserId();
        var result = await noteService.DeleteAsync(bookId, noteId, userId, ct);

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
