using Catalog.Api.Contracts;
using Catalog.Api.Validators;

namespace Catalog.Api.Tests.Unit;

public class ReadingPlanRequestValidatorTests
{
    private static ReadingPlanRequest ValidRequest() => new()
    {
        StartDate = new DateOnly(2026, 1, 5),
        TimeZone = "Europe/Moscow",
        Deadline = new DateOnly(2026, 2, 1),
        MinutesByWeekday = [20, 20, 20, 20, 20, 60, 60],
        DateOverrides = [new DateOverrideRequest { Date = new DateOnly(2026, 1, 7), Minutes = 0 }],
        WordsPerMinute = 200
    };

    [Fact]
    public void ValidRequest_Passes()
    {
        var result = new ReadingPlanRequestValidator().Validate(ValidRequest());
        Assert.True(result.IsValid);
    }

    [Theory]
    [InlineData("not/a-zone")]
    [InlineData("")]
    public void InvalidTimeZone_Fails(string timeZone)
    {
        var request = ValidRequest();
        request.TimeZone = timeZone;

        var result = new ReadingPlanRequestValidator().Validate(request);
        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, error => error.PropertyName == nameof(ReadingPlanRequest.TimeZone));
    }

    [Fact]
    public void DuplicateOverrideDates_Fail()
    {
        var request = ValidRequest();
        request.DateOverrides =
        [
            new DateOverrideRequest { Date = new DateOnly(2026, 1, 7), Minutes = 0 },
            new DateOverrideRequest { Date = new DateOnly(2026, 1, 7), Minutes = 10 }
        ];

        var result = new ReadingPlanRequestValidator().Validate(request);
        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, error => error.PropertyName == nameof(ReadingPlanRequest.DateOverrides));
    }

    [Theory]
    [InlineData(49)]
    [InlineData(501)]
    public void WordsPerMinuteOutsideRange_Fails(int wordsPerMinute)
    {
        var request = ValidRequest();
        request.WordsPerMinute = wordsPerMinute;

        var result = new ReadingPlanRequestValidator().Validate(request);
        Assert.False(result.IsValid);
    }

    [Fact]
    public void WeekdayMinutesLengthOrRange_Fails()
    {
        var wrongLength = ValidRequest();
        wrongLength.MinutesByWeekday = [10, 10];
        Assert.False(new ReadingPlanRequestValidator().Validate(wrongLength).IsValid);

        var outOfRange = ValidRequest();
        outOfRange.MinutesByWeekday = [10, 10, 10, 10, 10, 10, 721];
        Assert.False(new ReadingPlanRequestValidator().Validate(outOfRange).IsValid);
    }
}
