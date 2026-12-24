namespace Catalog.Api.Services.ReadingPlans;

public static class WordCountStatuses
{
    public const string NotRequested = "NotRequested";
    public const string Pending = "Pending";
    public const string Running = "Running";
    public const string Failed = "Failed";
    public const string Ready = "Ready";
}

public static class ReadingPlanStatuses
{
    public const string Active = "active";
    public const string Completed = "completed";
}

public static class ReadingPlanDayStatuses
{
    public const string Done = "done";
    public const string Overdue = "overdue";
    public const string Today = "today";
    public const string Upcoming = "upcoming";
}
