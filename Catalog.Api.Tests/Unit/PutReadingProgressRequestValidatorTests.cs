using Catalog.Api.Contracts;
using Catalog.Api.Validators;

namespace Catalog.Api.Tests.Unit;

public class PutReadingProgressRequestValidatorTests
{
    private readonly PutReadingProgressRequestValidator _validator = new();

    private static PutReadingProgressRequest Valid(
        string locationType = "epub",
        int locationVersion = 1,
        string location = "{\"type\":\"epub\",\"cfi\":\"epubcfi(/6/2!/4/2)\"}",
        decimal? percent = 42.5m,
        string status = "reading") =>
        new(locationType, locationVersion, location, percent, status);

    [Theory]
    [InlineData(0d)]
    [InlineData(100d)]
    [InlineData(null)]
    public void Validate_Accepts_ValidPercentBoundaries(double? percent)
    {
        var result = _validator.Validate(Valid(percent: percent is null ? null : (decimal)percent.Value));

        Assert.True(result.IsValid);
    }

    [Fact]
    public void Validate_Accepts_LocationAtMaximumLength()
    {
        var result = _validator.Validate(Valid(location: new string('x', 2048)));

        Assert.True(result.IsValid);
    }

    [Theory]
    [InlineData(-0.01)]
    [InlineData(100.01)]
    public void Validate_Rejects_PercentOutsideRange(decimal percent)
    {
        var result = _validator.Validate(Valid(percent: percent));

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, e => e.PropertyName == nameof(PutReadingProgressRequest.Percent));
    }

    [Theory]
    [InlineData(0)]
    [InlineData(2)]
    public void Validate_Rejects_LocationVersionOtherThanOne(int version)
    {
        var result = _validator.Validate(Valid(locationVersion: version));

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, e => e.PropertyName == nameof(PutReadingProgressRequest.LocationVersion));
    }

    [Theory]
    [InlineData("mobi")]
    [InlineData("EPUB")]
    [InlineData("")]
    public void Validate_Rejects_InvalidLocationType(string type)
    {
        var result = _validator.Validate(Valid(locationType: type));

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, e => e.PropertyName == nameof(PutReadingProgressRequest.LocationType));
    }

    [Theory]
    [InlineData("unread")]
    [InlineData("paused")]
    [InlineData("Finished")]
    public void Validate_Rejects_InvalidStatus(string status)
    {
        var result = _validator.Validate(Valid(status: status));

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, e => e.PropertyName == nameof(PutReadingProgressRequest.Status));
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData(null)]
    public void Validate_Rejects_EmptyLocation(string? location)
    {
        var result = _validator.Validate(Valid(location: location!));

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, e => e.PropertyName == nameof(PutReadingProgressRequest.Location));
    }

    [Fact]
    public void Validate_Rejects_LocationOverMaximumLength()
    {
        var result = _validator.Validate(Valid(location: new string('x', 2049)));

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, e => e.PropertyName == nameof(PutReadingProgressRequest.Location));
    }
}
