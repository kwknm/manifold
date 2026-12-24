using Catalog.Api.Database.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Catalog.Api.Database.Configurations;

public sealed class BookNoteConfiguration : IEntityTypeConfiguration<BookNote>
{
    public void Configure(EntityTypeBuilder<BookNote> builder)
    {
        builder.ToTable("BookNotes");
        builder.HasKey(x => x.Id);

        builder.Property(x => x.LocationType).HasMaxLength(16).IsRequired();
        builder.Property(x => x.LocationVersion).IsRequired();
        builder.Property(x => x.Location).HasMaxLength(2048).IsRequired();
        builder.Property(x => x.Quote).HasMaxLength(4000);
        builder.Property(x => x.Comment).HasMaxLength(4000);
        builder.Property(x => x.CreatedAt).IsRequired();
        builder.Property(x => x.UpdatedAt).IsRequired();

        builder.HasOne<Book>()
            .WithMany()
            .HasForeignKey(x => x.BookId)
            .OnDelete(DeleteBehavior.Cascade);

        builder.HasIndex(x => new { x.UserId, x.BookId })
            .HasDatabaseName("IX_BookNotes_UserId_BookId");
    }
}
