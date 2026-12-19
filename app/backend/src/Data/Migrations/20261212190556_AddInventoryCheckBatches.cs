using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace backend.src.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddInventoryCheckBatches : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "BatchId",
                table: "inventory_checks",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "inventory_check_batches",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    Status = table.Column<string>(type: "text", nullable: false),
                    CreatedBy = table.Column<Guid>(type: "uuid", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    ClosedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_inventory_check_batches", x => x.Id);
                    table.ForeignKey(
                        name: "FK_inventory_check_batches_employee_CreatedBy",
                        column: x => x.CreatedBy,
                        principalTable: "employee",
                        principalColumn: "Id");
                });

            migrationBuilder.CreateIndex(
                name: "IX_inventory_checks_BatchId_CopyId",
                table: "inventory_checks",
                columns: new[] { "BatchId", "CopyId" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_inventory_check_batches_CreatedBy",
                table: "inventory_check_batches",
                column: "CreatedBy");

            migrationBuilder.AddForeignKey(
                name: "FK_inventory_checks_inventory_check_batches_BatchId",
                table: "inventory_checks",
                column: "BatchId",
                principalTable: "inventory_check_batches",
                principalColumn: "Id");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_inventory_checks_inventory_check_batches_BatchId",
                table: "inventory_checks");

            migrationBuilder.DropTable(
                name: "inventory_check_batches");

            migrationBuilder.DropIndex(
                name: "IX_inventory_checks_BatchId_CopyId",
                table: "inventory_checks");

            migrationBuilder.DropColumn(
                name: "BatchId",
                table: "inventory_checks");
        }
    }
}
