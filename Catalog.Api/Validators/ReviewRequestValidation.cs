using System.Linq.Expressions;
using FluentValidation;

namespace Catalog.Api.Validators;

internal static class ReviewRequestValidation
{
    public static void AddRules<T>(
        AbstractValidator<T> validator,
        Expression<Func<T, string>> content,
        Expression<Func<T, decimal>> rating)
    {
        validator.RuleFor(content)
            .Cascade(CascadeMode.Stop)
            .NotEmpty()
            .MaximumLength(4000)
            .Must(value => !string.IsNullOrWhiteSpace(value))
            .WithMessage("Content must not be empty or whitespace.");

        validator.RuleFor(rating)
            .Must(value => value >= 0.5m && value <= 5m &&
                           value * 2m == decimal.Truncate(value * 2m))
            .WithMessage("Rating must be between 0.5 and 5 in steps of 0.5.");
    }
}
