namespace Catalog.Api.Database.Entities;

public class BookNote
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public Guid BookId { get; set; }
    public string LocationType { get; set; } = string.Empty;
    public int LocationVersion { get; set; }
    public string Location { get; set; } = string.Empty;
    public string? Quote { get; set; }
    public string? Comment { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
}
