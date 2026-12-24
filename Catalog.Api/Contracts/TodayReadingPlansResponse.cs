namespace Catalog.Api.Contracts;

public sealed class TodayReadingPlansResponse
{
    public int TodayGoalWords { get; set; }
    public int TodayRemainingWords { get; set; }
    public int TodayGoalMinutes { get; set; }
    public int TodayRemainingMinutes { get; set; }
    public List<TodayReadingPlanItemResponse> Items { get; set; } = [];
}

public sealed class TodayReadingPlanItemResponse
{
    public Guid PlanId { get; set; }
    public Guid BookId { get; set; }
    public string Title { get; set; } = string.Empty;
    public List<string> Authors { get; set; } = [];
    public string? CoverUrl { get; set; }
    public DateOnly Today { get; set; }
    public string TimeZone { get; set; } = string.Empty;
    public DateOnly StartDate { get; set; }
    public DateOnly FinishDate { get; set; }
    public DateOnly? Deadline { get; set; }
    public int WordsPerMinute { get; set; }
    public int TodayGoalWords { get; set; }
    public int TodayRemainingWords { get; set; }
    public int TodayGoalMinutes { get; set; }
    public int TodayRemainingMinutes { get; set; }
}
