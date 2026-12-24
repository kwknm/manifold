using Catalog.Api.Contracts;
using FluentValidation;

namespace Catalog.Api.Validators;

public sealed class UpdateBookNoteRequestValidator : AbstractValidator<UpdateBookNoteRequest>
{
    public UpdateBookNoteRequestValidator()
    {
        RuleFor(x => x.Quote)
            .MaximumLength(4000);

        RuleFor(x => x.Comment)
            .Cascade(CascadeMode.Stop)
            .MaximumLength(4000)
            .Must((request, comment) =>
                !string.IsNullOrWhiteSpace(request.Quote) || !string.IsNullOrWhiteSpace(comment))
            .WithMessage("Either quote or comment must be provided.");
    }
}
