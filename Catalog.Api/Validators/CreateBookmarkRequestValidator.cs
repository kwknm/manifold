using Catalog.Api.Contracts;
using FluentValidation;

namespace Catalog.Api.Validators;

public sealed class CreateBookmarkRequestValidator : AbstractValidator<CreateBookmarkRequest>
{
    public CreateBookmarkRequestValidator()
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
    }
}
