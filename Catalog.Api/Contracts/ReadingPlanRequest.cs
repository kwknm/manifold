namespace Catalog.Api.Contracts;

public sealed class DateOverrideRequest
{
    public DateOnly Date { get; set; }
    public int Minutes { get; set; }
}

public sealed class ReadingPlanRequest
{
    public DateOnly StartDate { get; set; }
    public string TimeZone { get; set; } = string.Empty;
    public DateOnly? Deadline { get; set; }
    public int[] MinutesByWeekday { get; set; } = [];
    public DateOverrideRequest[] DateOverrides { get; set; } = [];
    public int WordsPerMinute { get; set; }
}
