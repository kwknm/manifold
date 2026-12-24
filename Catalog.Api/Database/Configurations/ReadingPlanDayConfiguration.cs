using Catalog.Api.Database.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Catalog.Api.Database.Configurations;

public sealed class ReadingPlanDayConfiguration : IEntityTypeConfiguration<ReadingPlanDay>
{
    public void Configure(EntityTypeBuilder<ReadingPlanDay> builder)
    {
        builder.ToTable("ReadingPlanDays");
        builder.HasKey(x => x.Id);

        builder.Property(x => x.Date).IsRequired();
        builder.Property(x => x.PlannedMinutes).IsRequired();
        builder.Property(x => x.PlannedWords).IsRequired();
        builder.Property(x => x.StartWord).IsRequired();
        builder.Property(x => x.EndWord).IsRequired();

        builder.HasIndex(x => new { x.PlanId, x.Date }).IsUnique();
    }
}
