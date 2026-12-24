using Catalog.Api.Database.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Catalog.Api.Database.Configurations;

public sealed class BookmarkConfiguration : IEntityTypeConfiguration<Bookmark>
{
    public void Configure(EntityTypeBuilder<Bookmark> builder)
    {
        builder.ToTable("Bookmarks");
        builder.HasKey(x => x.Id);

        builder.Property(x => x.LocationType).HasMaxLength(16).IsRequired();
        builder.Property(x => x.LocationVersion).IsRequired();
        builder.Property(x => x.Location).HasMaxLength(2048).IsRequired();
        builder.Property(x => x.CreatedAt).IsRequired();

        builder.HasOne<Book>()
            .WithMany()
            .HasForeignKey(x => x.BookId)
            .OnDelete(DeleteBehavior.Cascade);

        builder.HasIndex(x => new { x.UserId, x.BookId })
            .HasDatabaseName("IX_Bookmarks_UserId_BookId");
    }
}
