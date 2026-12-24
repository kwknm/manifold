namespace Catalog.Api.Database.Entities;

public class Bookmark
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public Guid BookId { get; set; }
    public string LocationType { get; set; } = string.Empty;
    public int LocationVersion { get; set; }
    public string Location { get; set; } = string.Empty;
    public DateTimeOffset CreatedAt { get; set; }
}
