using Catalog.Api.Contracts;
using Catalog.Api.Validators;

namespace Catalog.Api.Tests.Unit;

public class BookNoteRequestValidatorTests
{
    private readonly CreateBookNoteRequestValidator _createValidator = new();
    private readonly UpdateBookNoteRequestValidator _updateValidator = new();

    private static CreateBookNoteRequest ValidCreate(
        string locationType = "epub",
        int locationVersion = 1,
        string location = "{\"type\":\"epub\",\"cfi\":\"epubcfi(/6/2!/4/2)\"}",
        string? quote = "A quote",
        string? comment = null) =>
        new(locationType, locationVersion, location, quote, comment);

    [Theory]
    [InlineData("epub")]
    [InlineData("pdf")]
    [InlineData("fb2")]
    public void Create_Accepts_SupportedLocationTypes(string locationType)
    {
        var result = _createValidator.Validate(ValidCreate(locationType: locationType));

        Assert.True(result.IsValid);
    }

    [Fact]
    public void Create_Accepts_QuoteOnly()
    {
        var result = _createValidator.Validate(ValidCreate(quote: "Quote", comment: null));

        Assert.True(result.IsValid);
    }

    [Fact]
    public void Create_Accepts_CommentOnly()
    {
        var result = _createValidator.Validate(ValidCreate(quote: null, comment: "Comment"));

        Assert.True(result.IsValid);
    }

    [Fact]
    public void Create_Accepts_Both()
    {
        var result = _createValidator.Validate(ValidCreate(quote: "Quote", comment: "Comment"));

        Assert.True(result.IsValid);
    }

    [Fact]
    public void Create_Accepts_TextAtMaximumLength()
    {
        var result = _createValidator.Validate(
            ValidCreate(quote: new string('q', 4000), comment: new string('c', 4000)));

        Assert.True(result.IsValid);
    }

    [Theory]
    [InlineData("mobi")]
    [InlineData("")]
    public void Create_Rejects_InvalidLocationType(string locationType)
    {
        var result = _createValidator.Validate(ValidCreate(locationType: locationType));

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors,
            e => e.PropertyName == nameof(CreateBookNoteRequest.LocationType));
    }

    [Theory]
    [InlineData(0)]
    [InlineData(2)]
    public void Create_Rejects_InvalidLocationVersion(int locationVersion)
    {
        var result = _createValidator.Validate(ValidCreate(locationVersion: locationVersion));

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors,
            e => e.PropertyName == nameof(CreateBookNoteRequest.LocationVersion));
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    public void Create_Rejects_EmptyLocation(string location)
    {
        var result = _createValidator.Validate(ValidCreate(location: location));

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors,
            e => e.PropertyName == nameof(CreateBookNoteRequest.Location));
    }

    [Fact]
    public void Create_Rejects_LocationOverMaximumLength()
    {
        var result = _createValidator.Validate(ValidCreate(location: new string('x', 2049)));

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors,
            e => e.PropertyName == nameof(CreateBookNoteRequest.Location));
    }

    [Theory]
    [InlineData(null, null)]
    [InlineData("  ", "  ")]
    [InlineData(null, "   ")]
    [InlineData("   ", null)]
    public void Create_Rejects_WhenBothTextsMissingOrWhitespace(string? quote, string? comment)
    {
        var result = _createValidator.Validate(ValidCreate(quote: quote, comment: comment));

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors,
            e => e.PropertyName == nameof(CreateBookNoteRequest.Comment));
    }

    [Fact]
    public void Create_Rejects_QuoteOverMaximumLength()
    {
        var result = _createValidator.Validate(ValidCreate(quote: new string('q', 4001)));

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors,
            e => e.PropertyName == nameof(CreateBookNoteRequest.Quote));
    }

    [Fact]
    public void Create_Rejects_CommentOverMaximumLength()
    {
        var result = _createValidator.Validate(ValidCreate(comment: new string('c', 4001)));

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors,
            e => e.PropertyName == nameof(CreateBookNoteRequest.Comment));
    }

    [Fact]
    public void Update_Accepts_ValidTexts()
    {
        var result = _updateValidator.Validate(
            new UpdateBookNoteRequest(new string('q', 4000), new string('c', 4000)));

        Assert.True(result.IsValid);
    }

    [Theory]
    [InlineData(null, null)]
    [InlineData("  ", "  ")]
    public void Update_Rejects_WhenBothTextsMissingOrWhitespace(string? quote, string? comment)
    {
        var result = _updateValidator.Validate(new UpdateBookNoteRequest(quote, comment));

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors,
            e => e.PropertyName == nameof(UpdateBookNoteRequest.Comment));
    }

    [Fact]
    public void Update_Rejects_TextOverMaximumLength()
    {
        var quoteResult = _updateValidator.Validate(
            new UpdateBookNoteRequest(new string('q', 4001), null));
        var commentResult = _updateValidator.Validate(
            new UpdateBookNoteRequest("Quote", new string('c', 4001)));

        Assert.False(quoteResult.IsValid);
        Assert.Contains(quoteResult.Errors,
            e => e.PropertyName == nameof(UpdateBookNoteRequest.Quote));
        Assert.False(commentResult.IsValid);
        Assert.Contains(commentResult.Errors,
            e => e.PropertyName == nameof(UpdateBookNoteRequest.Comment));
    }
}
