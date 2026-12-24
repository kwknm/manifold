using Catalog.Api.Database.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Catalog.Api.Database.Configurations;

public sealed class ReviewQuoteConfiguration : IEntityTypeConfiguration<ReviewQuote>
{
    public void Configure(EntityTypeBuilder<ReviewQuote> builder)
    {
        builder.ToTable("ReviewQuotes");
        builder.HasKey(x => new { x.ReviewId, x.BookNoteId });

        builder.HasOne<Review>()
            .WithMany()
            .HasForeignKey(x => x.ReviewId)
            .OnDelete(DeleteBehavior.Cascade);

        builder.HasOne<BookNote>()
            .WithMany()
            .HasForeignKey(x => x.BookNoteId)
            .OnDelete(DeleteBehavior.Cascade);

        builder.HasIndex(x => x.BookNoteId);
    }
}
