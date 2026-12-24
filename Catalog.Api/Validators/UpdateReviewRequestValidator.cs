using Catalog.Api.Contracts;
using FluentValidation;

namespace Catalog.Api.Validators;

public sealed class UpdateReviewRequestValidator : AbstractValidator<UpdateReviewRequest>
{
    public UpdateReviewRequestValidator()
    {
        ReviewRequestValidation.AddRules(this, x => x.Content, x => x.Rating);
    }
}
