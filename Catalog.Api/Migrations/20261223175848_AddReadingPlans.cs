using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Catalog.Api.Migrations
{
    /// <inheritdoc />
    public partial class AddReadingPlans : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "WordCount",
                table: "Books",
                type: "integer",
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "WordCountAnalyzedAt",
                table: "Books",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "WordCountErrorCode",
                table: "Books",
                type: "character varying(64)",
                maxLength: 64,
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "WordCountFailureCount",
                table: "Books",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<bool>(
                name: "WordCountIsEstimated",
                table: "Books",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "WordCountLeaseUntil",
                table: "Books",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "WordCountRetryAt",
                table: "Books",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "WordCountStatus",
                table: "Books",
                type: "character varying(16)",
                maxLength: 16,
                nullable: false,
                defaultValue: "NotRequested");

            migrationBuilder.CreateTable(
                name: "ReadingPlans",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    UserId = table.Column<Guid>(type: "uuid", nullable: false),
                    BookId = table.Column<Guid>(type: "uuid", nullable: false),
                    Status = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    StartDate = table.Column<DateOnly>(type: "date", nullable: false),
                    Deadline = table.Column<DateOnly>(type: "date", nullable: true),
                    FinishDate = table.Column<DateOnly>(type: "date", nullable: false),
                    TimeZone = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    WordsPerMinute = table.Column<int>(type: "integer", nullable: false),
                    MinutesByWeekday = table.Column<string>(type: "jsonb", nullable: false),
                    DateOverrides = table.Column<string>(type: "jsonb", nullable: false),
                    WordCount = table.Column<int>(type: "integer", nullable: false),
                    WordCountIsEstimated = table.Column<bool>(type: "boolean", nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    UpdatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    CompletedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ReadingPlans", x => x.Id);
                    table.ForeignKey(
                        name: "FK_ReadingPlans_Books_BookId",
                        column: x => x.BookId,
                        principalTable: "Books",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "ReadingPlanDays",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    PlanId = table.Column<Guid>(type: "uuid", nullable: false),
                    Date = table.Column<DateOnly>(type: "date", nullable: false),
                    PlannedMinutes = table.Column<int>(type: "integer", nullable: false),
                    PlannedWords = table.Column<int>(type: "integer", nullable: false),
                    StartWord = table.Column<int>(type: "integer", nullable: false),
                    EndWord = table.Column<int>(type: "integer", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ReadingPlanDays", x => x.Id);
                    table.ForeignKey(
                        name: "FK_ReadingPlanDays_ReadingPlans_PlanId",
                        column: x => x.PlanId,
                        principalTable: "ReadingPlans",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_ReadingPlanDays_PlanId_Date",
                table: "ReadingPlanDays",
                columns: new[] { "PlanId", "Date" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_ReadingPlans_BookId",
                table: "ReadingPlans",
                column: "BookId");

            migrationBuilder.CreateIndex(
                name: "IX_ReadingPlans_UserId_BookId_Active",
                table: "ReadingPlans",
                columns: new[] { "UserId", "BookId" },
                unique: true,
                filter: "\"Status\" = 'active'");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "ReadingPlanDays");

            migrationBuilder.DropTable(
                name: "ReadingPlans");

            migrationBuilder.DropColumn(
                name: "WordCount",
                table: "Books");

            migrationBuilder.DropColumn(
                name: "WordCountAnalyzedAt",
                table: "Books");

            migrationBuilder.DropColumn(
                name: "WordCountErrorCode",
                table: "Books");

            migrationBuilder.DropColumn(
                name: "WordCountFailureCount",
                table: "Books");

            migrationBuilder.DropColumn(
                name: "WordCountIsEstimated",
                table: "Books");

            migrationBuilder.DropColumn(
                name: "WordCountLeaseUntil",
                table: "Books");

            migrationBuilder.DropColumn(
                name: "WordCountRetryAt",
                table: "Books");

            migrationBuilder.DropColumn(
                name: "WordCountStatus",
                table: "Books");
        }
    }
}
