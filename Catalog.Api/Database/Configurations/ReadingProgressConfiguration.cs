using Catalog.Api.Database;
using Catalog.Api.Database.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Catalog.Api.Database.Configurations;

public sealed class ReadingProgressConfiguration : IEntityTypeConfiguration<ReadingProgress>
{
    public void Configure(EntityTypeBuilder<ReadingProgress> builder)
    {
        builder.ToTable("ReadingProgress");
        builder.HasKey(x => x.Id);

        builder.Property(x => x.LocationType).HasMaxLength(16).IsRequired();
        builder.Property(x => x.Location).HasMaxLength(2048).IsRequired();
        builder.Property(x => x.Status).HasMaxLength(16).IsRequired();
        builder.Property(x => x.Percent).HasPrecision(5, 2).IsRequired();
        builder.Property(x => x.UpdatedAt).IsRequired();

        builder.HasOne<Book>()
            .WithMany()
            .HasForeignKey(x => x.BookId)
            .OnDelete(DeleteBehavior.Cascade);

        builder.HasIndex(x => new { x.UserId, x.BookId })
            .IsUnique()
            .HasDatabaseName(DbExceptionExtensions.ReadingProgressUserBookIndexName);

        builder.HasIndex(x => new { x.UserId, x.Status, x.UpdatedAt })
            .HasDatabaseName("IX_ReadingProgress_UserId_Status_UpdatedAt");
    }
}
