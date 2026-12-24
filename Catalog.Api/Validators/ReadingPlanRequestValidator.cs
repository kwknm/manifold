using Catalog.Api.Contracts;
using FluentValidation;
using Shared;

namespace Catalog.Api.Validators;

public sealed class ReadingPlanRequestValidator : AbstractValidator<ReadingPlanRequest>
{
    public ReadingPlanRequestValidator()
    {
        RuleFor(x => x.StartDate)
            .NotEqual(default(DateOnly))
            .WithMessage("Start date is required.");

        RuleFor(x => x.TimeZone)
            .NotEmpty()
            .MaximumLength(64)
            .Must(IsValidTimeZone)
            .WithMessage("A valid IANA time zone is required.");

        RuleFor(x => x.Deadline)
            .NotEqual(default(DateOnly))
            .When(x => x.Deadline.HasValue)
            .WithMessage("Deadline must be a valid date.");

        RuleFor(x => x.MinutesByWeekday)
            .NotNull()
            .Must(minutes => minutes.Length == 7)
            .WithMessage("Minutes by weekday must contain 7 values.");

        RuleForEach(x => x.MinutesByWeekday)
            .InclusiveBetween(0, 720);

        RuleFor(x => x.WordsPerMinute)
            .InclusiveBetween(50, 500);

        RuleFor(x => x.DateOverrides)
            .NotNull()
            .Must(HaveUniqueDates)
            .WithMessage("Date overrides must not contain duplicate dates.");

        RuleForEach(x => x.DateOverrides).ChildRules(overrideRule =>
        {
            overrideRule.RuleFor(x => x.Date)
                .NotEqual(default(DateOnly));
            overrideRule.RuleFor(x => x.Minutes)
                .InclusiveBetween(0, 720);
        });
    }

    private static bool IsValidTimeZone(string timeZone)
    {
        if (string.IsNullOrWhiteSpace(timeZone))
        {
            return false;
        }

        try
        {
            _ = TimeZoneInfo.FindSystemTimeZoneById(timeZone);
            return true;
        }
        catch (TimeZoneNotFoundException)
        {
            return false;
        }
        catch (InvalidTimeZoneException)
        {
            return false;
        }
    }

    private static bool HaveUniqueDates(DateOverrideRequest[]? overrides)
    {
        if (overrides is null)
        {
            return false;
        }

        return overrides.Select(x => x.Date).Distinct().Count() == overrides.Length;
    }
}
