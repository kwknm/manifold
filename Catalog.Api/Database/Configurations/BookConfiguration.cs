using Catalog.Api.Database.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Catalog.Api.Database.Configurations;

public sealed class BookConfiguration : IEntityTypeConfiguration<Book>
{
    public void Configure(EntityTypeBuilder<Book> builder)
    {
        builder.Property(x => x.WordCountStatus)
            .HasMaxLength(16)
            .IsRequired()
            .HasDefaultValue("NotRequested");

        builder.Property(x => x.WordCountFailureCount)
            .HasDefaultValue(0);

        builder.Property(x => x.WordCountErrorCode)
            .HasMaxLength(64);
    }
}
