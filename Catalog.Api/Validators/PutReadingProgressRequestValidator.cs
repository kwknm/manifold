using Catalog.Api.Contracts;
using FluentValidation;

namespace Catalog.Api.Validators;

public sealed class PutReadingProgressRequestValidator : AbstractValidator<PutReadingProgressRequest>
{
    public PutReadingProgressRequestValidator()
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

        RuleFor(x => x.Percent)
            .InclusiveBetween(0m, 100m)
            .When(x => x.Percent.HasValue);

        RuleFor(x => x.Status)
            .Must(status => status is "reading" or "finished")
            .WithMessage("Status must be reading or finished.");
    }
}
