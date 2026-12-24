using Catalog.Api.Contracts;
using Catalog.Api.Validators;

namespace Catalog.Api.Tests.Unit;

public class BookmarkRequestValidatorTests
{
    private readonly CreateBookmarkRequestValidator _validator = new();

    private static CreateBookmarkRequest Valid(
        string locationType = "epub",
        int locationVersion = 1,
        string location = "{\"type\":\"epub\",\"cfi\":\"epubcfi(/6/2!/4/2)\"}") =>
        new(locationType, locationVersion, location);

    [Theory]
    [InlineData("epub")]
    [InlineData("pdf")]
    [InlineData("fb2")]
    public void Validate_Accepts_AllSupportedLocationTypes(string locationType)
    {
        var result = _validator.Validate(Valid(locationType: locationType));

        Assert.True(result.IsValid);
    }

    [Fact]
    public void Validate_Accepts_LocationAtMaximumLength()
    {
        var result = _validator.Validate(Valid(location: new string('x', 2048)));

        Assert.True(result.IsValid);
    }

    [Theory]
    [InlineData("mobi")]
    [InlineData("EPUB")]
    [InlineData("")]
    public void Validate_Rejects_InvalidLocationType(string locationType)
    {
        var result = _validator.Validate(Valid(locationType: locationType));

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors,
            e => e.PropertyName == nameof(CreateBookmarkRequest.LocationType));
    }

    [Theory]
    [InlineData(0)]
    [InlineData(2)]
    public void Validate_Rejects_LocationVersionOtherThanOne(int locationVersion)
    {
        var result = _validator.Validate(Valid(locationVersion: locationVersion));

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors,
            e => e.PropertyName == nameof(CreateBookmarkRequest.LocationVersion));
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData(null)]
    public void Validate_Rejects_EmptyLocation(string? location)
    {
        var result = _validator.Validate(Valid(location: location!));

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors,
            e => e.PropertyName == nameof(CreateBookmarkRequest.Location));
    }

    [Fact]
    public void Validate_Rejects_LocationOverMaximumLength()
    {
        var result = _validator.Validate(Valid(location: new string('x', 2049)));

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors,
            e => e.PropertyName == nameof(CreateBookmarkRequest.Location));
    }
}
