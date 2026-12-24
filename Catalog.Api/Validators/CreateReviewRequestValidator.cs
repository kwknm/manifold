using Catalog.Api.Contracts;
using FluentValidation;

namespace Catalog.Api.Validators;

public sealed class CreateReviewRequestValidator : AbstractValidator<CreateReviewRequest>
{
    public CreateReviewRequestValidator()
    {
        ReviewRequestValidation.AddRules(this, x => x.Content, x => x.Rating);
    }
}
