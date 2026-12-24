using Catalog.Api.Services.ReadingPlans;
using ErrorOr;

namespace Catalog.Api.Tests.Unit;

public class ReadingPlanSchedulerTests
{
    private static readonly DateOnly Monday = new(2026, 1, 5);

    private static ReadingPlanScheduleInput Input(
        int wordCount,
        int wordsPerMinute = 100,
        int[]? minutes = null,
        DateOnly? startDate = null,
        DateOnly? deadline = null,
        decimal percent = 0m,
        bool isFinished = false,
        IReadOnlyList<DateOverride>? overrides = null,
        DateOnly? today = null)
    {
        return new ReadingPlanScheduleInput(
            wordCount,
            false,
            percent,
            isFinished,
            wordsPerMinute,
            startDate ?? Monday,
            deadline,
            minutes ?? [10, 10, 10, 10, 10, 10, 10],
            overrides ?? [],
            today ?? Monday);
    }

    [Fact]
    public void FeasiblePlan_LastDayPartial_SumsWordsAndEndsAtWordCount()
    {
        var result = ReadingPlanScheduler.Compute(Input(
            wordCount: 1000,
            wordsPerMinute: 100,
            minutes: [7, 7, 0, 0, 0, 0, 0],
            deadline: Monday.AddDays(1)));

        Assert.False(result.IsError);
        var plan = result.Value;
        Assert.True(plan.Feasible);
        Assert.Null(plan.Reason);
        Assert.Equal(Monday.AddDays(1), plan.FinishDate);
        Assert.Equal(2, plan.Days.Count);
        Assert.Equal(700, plan.Days[0].PlannedWords);
        Assert.Equal(7, plan.Days[0].PlannedMinutes);
        Assert.Equal(0, plan.Days[0].StartWord);
        Assert.Equal(700, plan.Days[0].EndWord);
        Assert.Equal(300, plan.Days[1].PlannedWords);
        Assert.Equal(3, plan.Days[1].PlannedMinutes);
        Assert.Equal(700, plan.Days[1].StartWord);
        Assert.Equal(1000, plan.Days[1].EndWord);
        Assert.Equal(1000, plan.TotalWords);
        Assert.Equal(10, plan.TotalMinutes);
        Assert.Equal(1000, plan.Days.Sum(day => day.PlannedWords));
        Assert.Equal(100m, plan.Days[1].ToPercent);
    }

    [Fact]
    public void Progress_ReducesRemainingAndStartsFromReadWords()
    {
        var result = ReadingPlanScheduler.Compute(Input(
            wordCount: 1000, wordsPerMinute: 100, minutes: [2, 2, 0, 0, 0, 0, 0],
            percent: 42.55m));

        Assert.False(result.IsError);
        var plan = result.Value;
        Assert.Equal(425, plan.ReadWords);
        Assert.Equal(575, plan.RemainingWords);
        Assert.Equal(425, plan.Days[0].StartWord);
        Assert.Equal(575, plan.TotalWords);
        Assert.Equal(425 + 575, plan.Days[^1].EndWord);
    }

    [Fact]
    public void DeadlineUnreachable_ReportsShortfallSuggestionAndProjectedFinish()
    {
        var result = ReadingPlanScheduler.Compute(Input(
            wordCount: 1000,
            wordsPerMinute: 100,
            minutes: [1, 1, 1, 1, 1, 1, 1],
            deadline: Monday.AddDays(3)));

        Assert.False(result.IsError);
        var plan = result.Value;
        Assert.False(plan.Feasible);
        Assert.Equal("deadline", plan.Reason);
        Assert.Null(plan.FinishDate);
        Assert.Equal(6, plan.ShortfallMinutes);
        Assert.Equal(2, plan.SuggestedExtraMinutesPerDay);
        Assert.Equal(Monday.AddDays(9), plan.ProjectedFinishDate);
        Assert.Equal(4, plan.Days.Count);
        Assert.Equal(400, plan.TotalWords);
        Assert.Empty(plan.Warnings);
    }

    [Fact]
    public void ZeroOverrideDays_AreExcludedFromSuggestion()
    {
        var overrides = new List<DateOverride>
        {
            new(Monday, 2),
            new(Monday.AddDays(1), 2),
            new(Monday.AddDays(2), 2),
            new(Monday.AddDays(3), 0),
            new(Monday.AddDays(4), 0)
        };

        var result = ReadingPlanScheduler.Compute(Input(
            wordCount: 1000,
            wordsPerMinute: 100,
            minutes: [0, 0, 0, 0, 0, 0, 0],
            deadline: Monday.AddDays(4),
            overrides: overrides));

        Assert.False(result.IsError);
        var plan = result.Value;
        Assert.False(plan.Feasible);
        Assert.Equal(4, plan.ShortfallMinutes);
        Assert.Equal(2, plan.SuggestedExtraMinutesPerDay);
        Assert.Equal(3, plan.Days.Count);
        Assert.DoesNotContain(plan.Days, day => day.Date == Monday.AddDays(3));
    }

    [Fact]
    public void SuggestedExtraMinutes_ReturnsNullWhenCap720IsNotEnough()
    {
        var result = ReadingPlanScheduler.Compute(Input(
            wordCount: 145000,
            wordsPerMinute: 50,
            minutes: [700, 700, 700, 700, 700, 700, 700],
            deadline: Monday.AddDays(3)));

        Assert.False(result.IsError);
        var plan = result.Value;
        Assert.False(plan.Feasible);
        Assert.Null(plan.SuggestedExtraMinutesPerDay);
        Assert.Single(plan.Warnings);
    }

    [Fact]
    public void HorizonReached_ReportsHorizonReasonAndSuggestion()
    {
        var result = ReadingPlanScheduler.Compute(Input(
            wordCount: 20000,
            wordsPerMinute: 50,
            minutes: [1, 1, 1, 1, 1, 1, 1]));

        Assert.False(result.IsError);
        var plan = result.Value;
        Assert.False(plan.Feasible);
        Assert.Equal("horizon", plan.Reason);
        Assert.Null(plan.FinishDate);
        Assert.Null(plan.ProjectedFinishDate);
        Assert.Equal(35, plan.ShortfallMinutes);
        Assert.Equal(1, plan.SuggestedExtraMinutesPerDay);
        Assert.Equal(365, plan.Days.Count);
        Assert.Equal(Monday.AddDays(364), plan.Days[^1].Date);
    }

    [Fact]
    public void PlanFittingExactlyInto365Days_IsFeasible()
    {
        var result = ReadingPlanScheduler.Compute(Input(
            wordCount: 18250,
            wordsPerMinute: 50,
            minutes: [1, 1, 1, 1, 1, 1, 1]));

        Assert.False(result.IsError);
        var plan = result.Value;
        Assert.True(plan.Feasible);
        Assert.Equal(Monday.AddDays(364), plan.FinishDate);
        Assert.Equal(365, plan.Days.Count);
        Assert.Equal(18250, plan.Days[^1].EndWord);
    }

    [Fact]
    public void FutureStart_PlanningStartsAtStartDate()
    {
        var start = Monday.AddDays(3);
        var result = ReadingPlanScheduler.Compute(Input(
            wordCount: 100,
            wordsPerMinute: 100,
            minutes: [1, 1, 1, 1, 1, 1, 1],
            startDate: start));

        Assert.False(result.IsError);
        Assert.Equal(start, result.Value.Days[0].Date);
        Assert.Equal(start, result.Value.PlanningFrom);
    }

    [Fact]
    public void Status_IsComparedInWords_NotRoundedPercentages()
    {
        var date = Monday.AddDays(-1);
        var status = ReadingPlanScheduler.GetDayStatus(
            date, endWord: 50000, isFinishedBook: false, readWords: 49999, todayInPlanTz: Monday);

        Assert.Equal(ReadingPlanDayStatuses.Overdue, status);
        Assert.Equal(50m, ReadingPlanScheduler.RoundPercent(49999, 100000));
        Assert.Equal(50m, ReadingPlanScheduler.RoundPercent(50000, 100000));

        Assert.Equal(
            ReadingPlanDayStatuses.Done,
            ReadingPlanScheduler.GetDayStatus(
                Monday.AddDays(5), endWord: 100, isFinishedBook: false, readWords: 100, todayInPlanTz: Monday));

        Assert.Equal(
            ReadingPlanDayStatuses.Today,
            ReadingPlanScheduler.GetDayStatus(
                Monday, endWord: 100, isFinishedBook: false, readWords: 10, todayInPlanTz: Monday));

        Assert.Equal(
            ReadingPlanDayStatuses.Upcoming,
            ReadingPlanScheduler.GetDayStatus(
                Monday.AddDays(1), endWord: 100, isFinishedBook: false, readWords: 10, todayInPlanTz: Monday));

        Assert.Equal(
            ReadingPlanDayStatuses.Done,
            ReadingPlanScheduler.GetDayStatus(
                Monday, endWord: 100, isFinishedBook: true, readWords: 10, todayInPlanTz: Monday));
    }

    [Fact]
    public void ProgressFormula_ClampsAndHonorsFinishedFlag()
    {
        var atThreshold = ReadingPlanScheduler.CalculateProgress(1000, 99.5m, false);
        Assert.Equal((995, 5, false), atThreshold);

        var finished = ReadingPlanScheduler.CalculateProgress(1000, 99.5m, true);
        Assert.Equal((1000, 0, true), finished);

        var negative = ReadingPlanScheduler.CalculateProgress(1000, -5m, false);
        Assert.Equal(0, negative.ReadWords);
        Assert.Equal(1000, negative.RemainingWords);

        var over = ReadingPlanScheduler.CalculateProgress(1000, 150m, false);
        Assert.Equal(1000, over.ReadWords);
        Assert.Equal(0, over.RemainingWords);
    }

    [Fact]
    public void InvalidDeadlineOrNoMinutes_ReturnsError()
    {
        var badDeadline = ReadingPlanScheduler.Compute(Input(
            wordCount: 1000, deadline: Monday.AddDays(-1)));
        Assert.True(badDeadline.IsError);
        Assert.Equal("ReadingPlan.InvalidDeadline", badDeadline.FirstError.Code);

        var noMinutes = ReadingPlanScheduler.Compute(Input(
            wordCount: 1000, minutes: [0, 0, 0, 0, 0, 0, 0]));
        Assert.True(noMinutes.IsError);
        Assert.Equal("ReadingPlan.NoAvailableMinutes", noMinutes.FirstError.Code);
    }

    [Fact]
    public void Update_IgnoresPastOverrides_PreservesPastStart_AndRejectsOtherPastStart()
    {
        var existingStart = Monday.AddDays(-10);
        var overrides = new List<DateOverride>
        {
            new(Monday.AddDays(-1), 0),
            new(Monday.AddDays(1), 5)
        };

        var result = ReadingPlanScheduler.Compute(new ReadingPlanScheduleInput(
            1000, false, 0m, false, 100,
            existingStart, null, [10, 10, 10, 10, 10, 10, 10],
            overrides, Monday, IsUpdate: true, ExistingStartDate: existingStart));

        Assert.False(result.IsError);
        Assert.Single(result.Value.NormalizedOverrides);
        Assert.Equal(Monday.AddDays(1), result.Value.NormalizedOverrides[0].Date);
        Assert.Equal(Monday, result.Value.PlanningFrom);

        var changedPastStart = ReadingPlanScheduler.Compute(new ReadingPlanScheduleInput(
            1000, false, 0m, false, 100,
            Monday.AddDays(-2), null, [10, 10, 10, 10, 10, 10, 10],
            [], Monday, IsUpdate: true, ExistingStartDate: existingStart));

        Assert.True(changedPastStart.IsError);
        Assert.Equal("ReadingPlan.InvalidStartDate", changedPastStart.FirstError.Code);
    }

    [Fact]
    public void StartAndDeadlineOutsideRange_ReturnError()
    {
        Assert.True(ReadingPlanScheduler.Compute(Input(
            wordCount: 1000, startDate: Monday.AddDays(-1))).IsError);

        Assert.True(ReadingPlanScheduler.Compute(Input(
            wordCount: 1000, startDate: Monday.AddDays(366))).IsError);

        Assert.True(ReadingPlanScheduler.Compute(Input(
            wordCount: 1000, deadline: Monday.AddDays(365))).IsError);
    }
}
