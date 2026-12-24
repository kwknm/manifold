namespace Catalog.Api.Contracts;

public sealed class ReadingPlanDayResponse
{
    public DateOnly Date { get; set; }
    public int PlannedMinutes { get; set; }
    public int PlannedWords { get; set; }
    public int StartWord { get; set; }
    public int EndWord { get; set; }
    public decimal FromPercent { get; set; }
    public decimal ToPercent { get; set; }
    public string Status { get; set; } = string.Empty;
    public int? RemainingWords { get; set; }
}

public sealed class ReadingPlanResponse
{
    public Guid Id { get; set; }
    public Guid BookId { get; set; }
    public string Status { get; set; } = string.Empty;
    public DateOnly StartDate { get; set; }
    public DateOnly? Deadline { get; set; }
    public DateOnly FinishDate { get; set; }
    public string TimeZone { get; set; } = string.Empty;
    public int WordsPerMinute { get; set; }
    public int[] MinutesByWeekday { get; set; } = [];
    public DateOverrideRequest[] DateOverrides { get; set; } = [];
    public int WordCount { get; set; }
    public bool WordCountIsEstimated { get; set; }
    public decimal CurrentPercent { get; set; }
    public int ReadWords { get; set; }
    public DateOnly Today { get; set; }
    public int TodayGoalWords { get; set; }
    public int TodayRemainingWords { get; set; }
    public List<ReadingPlanDayResponse> Days { get; set; } = [];
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
    public DateTimeOffset? CompletedAt { get; set; }
}

public sealed record ReadingPlanLookup(ReadingPlanResponse? Plan);
