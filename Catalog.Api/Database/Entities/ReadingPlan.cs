namespace Catalog.Api.Database.Entities;

public class ReadingPlan
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public Guid BookId { get; set; }
    public string Status { get; set; } = "active";
    public DateOnly StartDate { get; set; }
    public DateOnly? Deadline { get; set; }
    public DateOnly FinishDate { get; set; }
    public string TimeZone { get; set; } = string.Empty;
    public int WordsPerMinute { get; set; }
    public int[] MinutesByWeekday { get; set; } = [];
    public List<DateOverrideEntity> DateOverrides { get; set; } = [];
    public int WordCount { get; set; }
    public bool WordCountIsEstimated { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
    public DateTimeOffset? CompletedAt { get; set; }

    public ICollection<ReadingPlanDay> Days { get; set; } = [];
}

public class DateOverrideEntity
{
    public DateOnly Date { get; set; }
    public int Minutes { get; set; }
}
