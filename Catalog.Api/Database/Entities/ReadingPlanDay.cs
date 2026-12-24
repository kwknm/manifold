namespace Catalog.Api.Database.Entities;

public class ReadingPlanDay
{
    public Guid Id { get; set; }
    public Guid PlanId { get; set; }
    public DateOnly Date { get; set; }
    public int PlannedMinutes { get; set; }
    public int PlannedWords { get; set; }
    public int StartWord { get; set; }
    public int EndWord { get; set; }
}
