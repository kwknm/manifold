using ErrorOr;

namespace Catalog.Api.Services.ReadingPlans;

public sealed record DateOverride(DateOnly Date, int Minutes);

public sealed record ReadingPlanScheduleInput(
    int WordCount,
    bool WordCountIsEstimated,
    decimal CurrentPercent,
    bool IsFinished,
    int WordsPerMinute,
    DateOnly StartDate,
    DateOnly? Deadline,
    IReadOnlyList<int> MinutesByWeekday,
    IReadOnlyList<DateOverride> DateOverrides,
    DateOnly TodayInPlanTz,
    bool IsUpdate = false,
    DateOnly? ExistingStartDate = null);

public sealed record PlannedDay(
    DateOnly Date,
    int PlannedMinutes,
    int PlannedWords,
    int StartWord,
    int EndWord,
    decimal FromPercent,
    decimal ToPercent,
    string Status);

public sealed record ReadingPlanComputation(
    bool Feasible,
    string? Reason,
    DateOnly? FinishDate,
    DateOnly? ProjectedFinishDate,
    IReadOnlyList<PlannedDay> Days,
    int TotalMinutes,
    int TotalWords,
    int? ShortfallMinutes,
    int? SuggestedExtraMinutesPerDay,
    IReadOnlyList<string> Warnings,
    DateOnly PlanningFrom,
    DateOnly WindowEnd,
    int ReadWords,
    int RemainingWords,
    IReadOnlyList<DateOverride> NormalizedOverrides);

public static class ReadingPlanScheduler
{
    public const int HorizonDays = 365;
    public const int MaxMinutesPerDay = 720;

    public static (int ReadWords, int RemainingWords, bool IsFinishedBook) CalculateProgress(
        int wordCount, decimal percent, bool isFinished)
    {
        if (wordCount <= 0)
        {
            return (0, 0, isFinished);
        }

        var readWords = isFinished
            ? wordCount
            : (int)Math.Clamp(Math.Floor(wordCount * percent / 100m), 0, wordCount);

        return (readWords, wordCount - readWords, isFinished);
    }

    public static string GetDayStatus(
        DateOnly date, int endWord, bool isFinishedBook, int readWords, DateOnly todayInPlanTz)
    {
        if (isFinishedBook || readWords >= endWord)
        {
            return ReadingPlanDayStatuses.Done;
        }

        if (date < todayInPlanTz)
        {
            return ReadingPlanDayStatuses.Overdue;
        }

        return date == todayInPlanTz
            ? ReadingPlanDayStatuses.Today
            : ReadingPlanDayStatuses.Upcoming;
    }

    public static decimal RoundPercent(int words, int wordCount)
        => wordCount <= 0 ? 0m : Math.Round(words * 100m / wordCount, 2, MidpointRounding.AwayFromZero);

    public static ErrorOr<ReadingPlanComputation> Compute(ReadingPlanScheduleInput input)
    {
        if (input.WordCount <= 0)
        {
            return Error.Validation(
                code: "BookVolumeUnavailable",
                description: "Book volume is unavailable.");
        }

        if (input.WordsPerMinute is < 50 or > 500)
        {
            return Error.Validation(
                code: "ReadingPlan.InvalidWordsPerMinute",
                description: "Reading speed must be between 50 and 500 words per minute.");
        }

        if (input.MinutesByWeekday.Count != 7 ||
            input.MinutesByWeekday.Any(minutes => minutes is < 0 or > MaxMinutesPerDay))
        {
            return Error.Validation(
                code: "ReadingPlan.InvalidMinutes",
                description: "Minutes by weekday must contain 7 values between 0 and 720.");
        }

        if (input.StartDate < input.TodayInPlanTz ||
            input.StartDate > input.TodayInPlanTz.AddDays(HorizonDays))
        {
            if (!(input.IsUpdate && input.ExistingStartDate == input.StartDate))
            {
                return Error.Validation(
                    code: "ReadingPlan.InvalidStartDate",
                    description: "Start date is outside the allowed range.");
            }
        }

        var planningFrom = input.StartDate > input.TodayInPlanTz ? input.StartDate : input.TodayInPlanTz;
        var horizonEnd = planningFrom.AddDays(HorizonDays - 1);

        if (input.Deadline is { } deadline)
        {
            if (deadline < planningFrom || deadline > horizonEnd)
            {
                return Error.Validation(
                    code: "ReadingPlan.InvalidDeadline",
                    description: "Deadline is outside the planning horizon.");
            }
        }

        var normalizedOverrides = new List<DateOverride>();

        foreach (var dateOverride in input.DateOverrides)
        {
            if (dateOverride.Minutes is < 0 or > MaxMinutesPerDay)
            {
                return Error.Validation(
                    code: "ReadingPlan.InvalidOverrideMinutes",
                    description: "Override minutes must be between 0 and 720.");
            }

            if (input.IsUpdate && dateOverride.Date < input.TodayInPlanTz)
            {
                // Past overrides are ignored on update: past days are immutable history.
                continue;
            }

            if (dateOverride.Date < planningFrom ||
                dateOverride.Date > horizonEnd ||
                (input.Deadline is { } d && dateOverride.Date > d))
            {
                return Error.Validation(
                    code: "ReadingPlan.InvalidOverrideDate",
                    description: "Override date is outside the planning window.");
            }

            normalizedOverrides.Add(dateOverride);
        }

        var windowEnd = input.Deadline ?? horizonEnd;

        var activeDays = 0;
        long effectiveMinutesSum = 0;
        var effectiveMinutes = new List<int>();

        for (var date = planningFrom; date <= windowEnd; date = date.AddDays(1))
        {
            var minutes = EffectiveMinutes(date, input.MinutesByWeekday, normalizedOverrides);
            if (minutes > 0)
            {
                activeDays++;
                effectiveMinutesSum += minutes;
                effectiveMinutes.Add(minutes);
            }
        }

        if (activeDays == 0)
        {
            return Error.Validation(
                code: "ReadingPlan.NoAvailableMinutes",
                description: "No available reading minutes in the selected window.");
        }

        var (readWords, remainingWords, isFinishedBook) = CalculateProgress(
            input.WordCount, input.CurrentPercent, input.IsFinished);

        var targetDays = BuildDays(
            planningFrom, windowEnd, input, normalizedOverrides, readWords, remainingWords, isFinishedBook, input.TodayInPlanTz);

        var remainingAfterTarget = remainingWords - targetDays.Sum(day => day.PlannedWords);
        var feasible = remainingAfterTarget <= 0;
        string? reason = null;
        DateOnly? finishDate = feasible && targetDays.Count > 0 ? targetDays[^1].Date : null;
        DateOnly? projectedFinishDate = null;
        int? shortfallMinutes = null;
        int? suggestedExtraMinutes = null;
        var warnings = new List<string>();

        if (!feasible)
        {
            reason = input.Deadline.HasValue ? "deadline" : "horizon";

            var requiredMinutes = DivideCeil(remainingWords, input.WordsPerMinute);
            shortfallMinutes = (int)Math.Max(0, requiredMinutes - effectiveMinutesSum);

            suggestedExtraMinutes = SuggestExtraMinutes(requiredMinutes, effectiveMinutes);

            if (suggestedExtraMinutes is null)
            {
                warnings.Add("Remaining volume cannot be scheduled within 720 minutes per day; extend the deadline or horizon.");
            }

            if (input.Deadline.HasValue)
            {
                var projected = BuildDays(
                    planningFrom, horizonEnd, input, normalizedOverrides, readWords, remainingWords,
                    isFinishedBook, input.TodayInPlanTz, applyStatusCutoff: false);

                if (projected.Sum(day => day.PlannedWords) >= remainingWords && projected.Count > 0)
                {
                    projectedFinishDate = projected[^1].Date;
                }
            }
        }
        else if (remainingWords > 0 && targetDays.Count == 0)
        {
            // Defensive: remaining words exist but no day was scheduled.
            reason = input.Deadline.HasValue ? "deadline" : "horizon";
            feasible = false;
        }

        return new ReadingPlanComputation(
            feasible,
            reason,
            finishDate,
            projectedFinishDate,
            targetDays,
            targetDays.Sum(day => day.PlannedMinutes),
            targetDays.Sum(day => day.PlannedWords),
            shortfallMinutes,
            suggestedExtraMinutes,
            warnings,
            planningFrom,
            windowEnd,
            readWords,
            remainingWords,
            normalizedOverrides);
    }

    private static List<PlannedDay> BuildDays(
        DateOnly from,
        DateOnly to,
        ReadingPlanScheduleInput input,
        IReadOnlyList<DateOverride> overrides,
        int readWords,
        int remainingWords,
        bool isFinishedBook,
        DateOnly today,
        bool applyStatusCutoff = true)
    {
        var days = new List<PlannedDay>();
        var remaining = remainingWords;
        var boundary = readWords;

        for (var date = from; date <= to && remaining > 0; date = date.AddDays(1))
        {
            var minutes = EffectiveMinutes(date, input.MinutesByWeekday, overrides);
            if (minutes <= 0)
            {
                continue;
            }

            var capacityWords = minutes * input.WordsPerMinute;
            var plannedWords = Math.Min(capacityWords, remaining);
            if (plannedWords <= 0)
            {
                continue;
            }

            var plannedMinutes = DivideCeil(plannedWords, input.WordsPerMinute);
            var startWord = boundary;
            var endWord = startWord + plannedWords;

            days.Add(new PlannedDay(
                date,
                plannedMinutes,
                plannedWords,
                startWord,
                endWord,
                RoundPercent(startWord, input.WordCount),
                RoundPercent(endWord, input.WordCount),
                GetDayStatus(date, endWord, isFinishedBook, readWords, today)));

            boundary = endWord;
            remaining -= plannedWords;
        }

        return days;
    }

    private static int EffectiveMinutes(DateOnly date, IReadOnlyList<int> minutesByWeekday,
        IReadOnlyList<DateOverride> overrides)
    {
        foreach (var dateOverride in overrides)
        {
            if (dateOverride.Date == date)
            {
                return dateOverride.Minutes;
            }
        }

        var index = ((int)date.DayOfWeek + 6) % 7;
        return minutesByWeekday[index];
    }

    private static int? SuggestExtraMinutes(int requiredMinutes, IReadOnlyList<int> minutes)
    {
        long current = minutes.Sum(minutesValue => (long)minutesValue);
        if (current >= requiredMinutes)
        {
            return 0;
        }

        long maxCapacity = minutes.Sum(minutesValue => (long)MaxMinutesPerDay);
        if (maxCapacity < requiredMinutes)
        {
            return null;
        }

        var low = 1;
        var high = MaxMinutesPerDay;

        while (low < high)
        {
            var mid = (low + high) / 2;
            long total = minutes.Sum(minutesValue => (long)Math.Min(MaxMinutesPerDay, minutesValue + mid));

            if (total >= requiredMinutes)
            {
                high = mid;
            }
            else
            {
                low = mid + 1;
            }
        }

        return low;
    }

    private static int DivideCeil(int value, int divisor)
        => value <= 0 ? 0 : (value + divisor - 1) / divisor;
}
