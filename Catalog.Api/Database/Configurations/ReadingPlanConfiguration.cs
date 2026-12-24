using System.Text.Json;
using Catalog.Api.Database.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;

namespace Catalog.Api.Database.Configurations;

public sealed class ReadingPlanConfiguration : IEntityTypeConfiguration<ReadingPlan>
{
    public const string ActiveIndexName = "IX_ReadingPlans_UserId_BookId_Active";

    public void Configure(EntityTypeBuilder<ReadingPlan> builder)
    {
        builder.ToTable("ReadingPlans");
        builder.HasKey(x => x.Id);

        builder.Property(x => x.Status).HasMaxLength(16).IsRequired();
        builder.Property(x => x.TimeZone).HasMaxLength(64).IsRequired();
        builder.Property(x => x.WordsPerMinute).IsRequired();
        builder.Property(x => x.WordCount).IsRequired();
        builder.Property(x => x.WordCountIsEstimated).IsRequired();
        builder.Property(x => x.CreatedAt).IsRequired();
        builder.Property(x => x.UpdatedAt).IsRequired();

        var minutesConverter = new ValueConverter<int[], string>(
            value => JsonSerializer.Serialize(value, (JsonSerializerOptions?)null),
            value => JsonSerializer.Deserialize<int[]>(value, (JsonSerializerOptions?)null) ?? new int[0]);

        var minutesComparer = new ValueComparer<int[]>(
            (left, right) => left != null && right != null && left.SequenceEqual(right),
            value => value.Aggregate(0, (hash, item) => HashCode.Combine(hash, item)),
            value => value.ToArray());

        builder.Property(x => x.MinutesByWeekday)
            .HasColumnType("jsonb")
            .HasConversion(minutesConverter, minutesComparer)
            .IsRequired();

        var overridesConverter = new ValueConverter<List<DateOverrideEntity>, string>(
            value => JsonSerializer.Serialize(value, (JsonSerializerOptions?)null),
            value => JsonSerializer.Deserialize<List<DateOverrideEntity>>(value, (JsonSerializerOptions?)null)
                     ?? new List<DateOverrideEntity>());

        var overridesComparer = new ValueComparer<List<DateOverrideEntity>>(
            (left, right) => left != null && right != null && left.SequenceEqual(right),
            value => value.Aggregate(0, (hash, item) => HashCode.Combine(hash, item.Date, item.Minutes)),
            value => value.Select(item => new DateOverrideEntity { Date = item.Date, Minutes = item.Minutes }).ToList());

        builder.Property(x => x.DateOverrides)
            .HasColumnType("jsonb")
            .HasConversion(overridesConverter, overridesComparer)
            .IsRequired();

        builder.HasOne<Book>()
            .WithMany()
            .HasForeignKey(x => x.BookId)
            .OnDelete(DeleteBehavior.Cascade);

        builder.HasMany(x => x.Days)
            .WithOne()
            .HasForeignKey(x => x.PlanId)
            .OnDelete(DeleteBehavior.Cascade);

        builder.HasIndex(x => new { x.UserId, x.BookId })
            .IsUnique()
            .HasFilter("\"Status\" = 'active'")
            .HasDatabaseName(ActiveIndexName);
    }
}
