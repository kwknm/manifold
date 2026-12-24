namespace Catalog.Api.Contracts;

public sealed class ReadingPlanPreviewDayResponse
{
    public DateOnly Date { get; set; }
    public int PlannedMinutes { get; set; }
    public int PlannedWords { get; set; }
    public int StartWord { get; set; }
    public int EndWord { get; set; }
    public decimal FromPercent { get; set; }
    public decimal ToPercent { get; set; }
    public string Status { get; set; } = string.Empty;
}

public sealed class ReadingPlanPreviewResponse
{
    public bool Feasible { get; set; }
    public string? Reason { get; set; }
    public DateOnly? FinishDate { get; set; }
    public DateOnly? ProjectedFinishDate { get; set; }
    public List<ReadingPlanPreviewDayResponse> Days { get; set; } = [];
    public int TotalMinutes { get; set; }
    public int TotalWords { get; set; }
    public int? ShortfallMinutes { get; set; }
    public int? SuggestedExtraMinutesPerDay { get; set; }
    public List<string> Warnings { get; set; } = [];
}
