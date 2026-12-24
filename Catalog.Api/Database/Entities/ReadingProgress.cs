namespace Catalog.Api.Database.Entities;

public class ReadingProgress
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public Guid BookId { get; set; }
    public string LocationType { get; set; } = string.Empty;
    public int LocationVersion { get; set; }
    public string Location { get; set; } = string.Empty;
    public decimal Percent { get; set; }
    public string Status { get; set; } = string.Empty;
    public DateTimeOffset UpdatedAt { get; set; }
}
