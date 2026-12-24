using Catalog.Api.Contracts;
using Catalog.Api.Validators;

namespace Catalog.Api.Tests.Unit;

public class ReviewRequestValidatorTests
{
    private readonly CreateReviewRequestValidator _createValidator = new();
    private readonly UpdateReviewRequestValidator _updateValidator = new();

    public static TheoryData<decimal> ValidRatings => new()
    {
        0.5m, 1m, 1.5m, 2.5m, 4.5m, 5m
    };

    public static TheoryData<decimal> InvalidRatings => new()
    {
        0m, 0.3m, 0.75m, 1.2m, 1.25m, -0.5m, 5.1m, 5.5m, 6m
    };

    [Theory]
    [MemberData(nameof(ValidRatings))]
    public void Create_Accepts_ValidRating(decimal rating)
    {
        var result = _createValidator.Validate(
            new CreateReviewRequest("Great book", rating));

        Assert.True(result.IsValid);
    }

    [Theory]
    [MemberData(nameof(ValidRatings))]
    public void Update_Accepts_ValidRating(decimal rating)
    {
        var result = _updateValidator.Validate(
            new UpdateReviewRequest("Great book", rating));

        Assert.True(result.IsValid);
    }

    [Theory]
    [MemberData(nameof(InvalidRatings))]
    public void Create_Rejects_InvalidRating(decimal rating)
    {
        var result = _createValidator.Validate(
            new CreateReviewRequest("Great book", rating));

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors,
            error => error.PropertyName == nameof(CreateReviewRequest.Rating));
    }

    [Theory]
    [MemberData(nameof(InvalidRatings))]
    public void Update_Rejects_InvalidRating(decimal rating)
    {
        var result = _updateValidator.Validate(
            new UpdateReviewRequest("Great book", rating));

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors,
            error => error.PropertyName == nameof(UpdateReviewRequest.Rating));
    }

    [Fact]
    public void Create_Rejects_DefaultRequestWithoutThrowing()
    {
        var request = new CreateReviewRequest(null!, 0m);

        var result = _createValidator.Validate(request);

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors,
            error => error.PropertyName == nameof(CreateReviewRequest.Content));
        Assert.Contains(result.Errors,
            error => error.PropertyName == nameof(CreateReviewRequest.Rating));
    }

    [Fact]
    public void Create_Accepts_ContentAtMaximumLength()
    {
        var result = _createValidator.Validate(
            new CreateReviewRequest(new string('x', 4000), 4m));

        Assert.True(result.IsValid);
    }

    [Fact]
    public void Create_Accepts_ContentWithSurroundingSpacesWithinRawLimit()
    {
        var padded = "  " + new string('x', 3996) + "  ";

        var result = _createValidator.Validate(
            new CreateReviewRequest(padded, 4m));

        Assert.True(result.IsValid);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    public void Create_Rejects_EmptyOrWhitespaceContent(string content)
    {
        var result = _createValidator.Validate(
            new CreateReviewRequest(content, 4m));

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors,
            error => error.PropertyName == nameof(CreateReviewRequest.Content));
    }

    [Fact]
    public void Create_Rejects_NullContent()
    {
        var result = _createValidator.Validate(
            new CreateReviewRequest(null!, 4m));

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors,
            error => error.PropertyName == nameof(CreateReviewRequest.Content));
    }

    [Fact]
    public void Create_Rejects_ContentOverMaximumLength()
    {
        var result = _createValidator.Validate(
            new CreateReviewRequest(new string('x', 4001), 4m));

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors,
            error => error.PropertyName == nameof(CreateReviewRequest.Content));
    }

    [Fact]
    public void Create_Rejects_ContentOverMaximumLengthAfterPadding()
    {
        var padded = "  " + new string('x', 3999) + "  ";

        var result = _createValidator.Validate(
            new CreateReviewRequest(padded, 4m));

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors,
            error => error.PropertyName == nameof(CreateReviewRequest.Content));
    }
}
