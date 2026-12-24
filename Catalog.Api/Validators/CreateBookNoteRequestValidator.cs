using Catalog.Api.Contracts;
using FluentValidation;

namespace Catalog.Api.Validators;

public sealed class CreateBookNoteRequestValidator : AbstractValidator<CreateBookNoteRequest>
{
    public CreateBookNoteRequestValidator()
    {
        RuleFor(x => x.LocationType)
            .Must(type => type is "epub" or "pdf" or "fb2")
            .WithMessage("LocationType must be epub, pdf or fb2.");

        RuleFor(x => x.LocationVersion)
            .Equal(1)
            .WithMessage("LocationVersion must be 1.");

        RuleFor(x => x.Location)
            .NotEmpty()
            .MaximumLength(2048)
            .Must(location => !string.IsNullOrWhiteSpace(location))
            .WithMessage("Location must not be empty or whitespace.");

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
