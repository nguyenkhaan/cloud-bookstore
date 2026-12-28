using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace backend.src.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddStockOutInventoryCountApprovalAndBuybackColumns : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "DisplayTitle",
                table: "stock_receipt_lines",
                type: "character varying(255)",
                maxLength: 255,
                nullable: true);

            migrationBuilder.AddColumn<long>(
                name: "ExpectedSellingPrice",
                table: "stock_receipt_lines",
                type: "bigint",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "approval_requests",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    RequestType = table.Column<string>(type: "character varying(40)", maxLength: 40, nullable: false),
                    SourceEntityType = table.Column<string>(type: "character varying(50)", maxLength: 50, nullable: false),
                    SourceEntityId = table.Column<Guid>(type: "uuid", nullable: false),
                    ReferenceCode = table.Column<string>(type: "character varying(50)", maxLength: 50, nullable: false),
                    TitleName = table.Column<string>(type: "character varying(255)", maxLength: 255, nullable: false),
                    Amount = table.Column<long>(type: "bigint", nullable: false),
                    Reason = table.Column<string>(type: "character varying(1000)", maxLength: 1000, nullable: false),
                    Details = table.Column<string>(type: "character varying(2000)", maxLength: 2000, nullable: true),
                    Status = table.Column<string>(type: "text", nullable: false),
                    RequestedBy = table.Column<Guid>(type: "uuid", nullable: false),
                    RequestedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    DecidedBy = table.Column<Guid>(type: "uuid", nullable: true),
                    DecidedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    DecisionReason = table.Column<string>(type: "character varying(1000)", maxLength: 1000, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_approval_requests", x => x.Id);
                    table.ForeignKey(
                        name: "FK_approval_requests_employee_DecidedBy",
                        column: x => x.DecidedBy,
                        principalTable: "employee",
                        principalColumn: "Id");
                    table.ForeignKey(
                        name: "FK_approval_requests_employee_RequestedBy",
                        column: x => x.RequestedBy,
                        principalTable: "employee",
                        principalColumn: "Id");
                });

            migrationBuilder.CreateTable(
                name: "inventory_counts",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    CountCode = table.Column<string>(type: "character varying(30)", maxLength: 30, nullable: false),
                    ScopeLabel = table.Column<string>(type: "character varying(150)", maxLength: 150, nullable: false),
                    ShelfCode = table.Column<string>(type: "character varying(30)", maxLength: 30, nullable: true),
                    CategoryId = table.Column<Guid>(type: "uuid", nullable: true),
                    SeriesId = table.Column<Guid>(type: "uuid", nullable: true),
                    Status = table.Column<string>(type: "text", nullable: false),
                    ExpectedCount = table.Column<int>(type: "integer", nullable: false),
                    ScannedCount = table.Column<int>(type: "integer", nullable: false),
                    VarianceCount = table.Column<int>(type: "integer", nullable: false),
                    Note = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true),
                    CreatedBy = table.Column<Guid>(type: "uuid", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    ClosedBy = table.Column<Guid>(type: "uuid", nullable: true),
                    ClosedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_inventory_counts", x => x.Id);
                    table.ForeignKey(
                        name: "FK_inventory_counts_book_series_SeriesId",
                        column: x => x.SeriesId,
                        principalTable: "book_series",
                        principalColumn: "Id");
                    table.ForeignKey(
                        name: "FK_inventory_counts_categories_CategoryId",
                        column: x => x.CategoryId,
                        principalTable: "categories",
                        principalColumn: "Id");
                    table.ForeignKey(
                        name: "FK_inventory_counts_employee_ClosedBy",
                        column: x => x.ClosedBy,
                        principalTable: "employee",
                        principalColumn: "Id");
                    table.ForeignKey(
                        name: "FK_inventory_counts_employee_CreatedBy",
                        column: x => x.CreatedBy,
                        principalTable: "employee",
                        principalColumn: "Id");
                });

            migrationBuilder.CreateTable(
                name: "stock_outs",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    Code = table.Column<string>(type: "character varying(30)", maxLength: 30, nullable: false),
                    StockOutType = table.Column<string>(type: "character varying(40)", maxLength: 40, nullable: false),
                    StockOutTypeLabel = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: false),
                    TargetStatus = table.Column<string>(type: "text", nullable: false),
                    Status = table.Column<string>(type: "text", nullable: false),
                    Reason = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: false),
                    EvidenceFileName = table.Column<string>(type: "character varying(255)", maxLength: 255, nullable: true),
                    TotalCost = table.Column<long>(type: "bigint", nullable: false),
                    CreatedBy = table.Column<Guid>(type: "uuid", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    ApprovedBy = table.Column<Guid>(type: "uuid", nullable: true),
                    ApprovedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    DecisionReason = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true),
                    ConfirmedBy = table.Column<Guid>(type: "uuid", nullable: true),
                    ConfirmedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_stock_outs", x => x.Id);
                    table.ForeignKey(
                        name: "FK_stock_outs_employee_ApprovedBy",
                        column: x => x.ApprovedBy,
                        principalTable: "employee",
                        principalColumn: "Id");
                    table.ForeignKey(
                        name: "FK_stock_outs_employee_ConfirmedBy",
                        column: x => x.ConfirmedBy,
                        principalTable: "employee",
                        principalColumn: "Id");
                    table.ForeignKey(
                        name: "FK_stock_outs_employee_CreatedBy",
                        column: x => x.CreatedBy,
                        principalTable: "employee",
                        principalColumn: "Id");
                });

            migrationBuilder.CreateTable(
                name: "inventory_count_lines",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    CountId = table.Column<Guid>(type: "uuid", nullable: false),
                    CopyId = table.Column<Guid>(type: "uuid", nullable: false),
                    CopyBarcode = table.Column<string>(type: "character varying(30)", maxLength: 30, nullable: false),
                    PreviousStatus = table.Column<string>(type: "text", nullable: false),
                    ExpectedStatus = table.Column<string>(type: "text", nullable: false),
                    IsScanned = table.Column<bool>(type: "boolean", nullable: false),
                    ScannedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    ScannedBy = table.Column<Guid>(type: "uuid", nullable: true),
                    ObservedStatus = table.Column<string>(type: "text", nullable: true),
                    VarianceType = table.Column<string>(type: "text", nullable: true),
                    Note = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_inventory_count_lines", x => x.Id);
                    table.ForeignKey(
                        name: "FK_inventory_count_lines_book_copies_CopyId",
                        column: x => x.CopyId,
                        principalTable: "book_copies",
                        principalColumn: "Id");
                    table.ForeignKey(
                        name: "FK_inventory_count_lines_employee_ScannedBy",
                        column: x => x.ScannedBy,
                        principalTable: "employee",
                        principalColumn: "Id");
                    table.ForeignKey(
                        name: "FK_inventory_count_lines_inventory_counts_CountId",
                        column: x => x.CountId,
                        principalTable: "inventory_counts",
                        principalColumn: "Id");
                });

            migrationBuilder.CreateTable(
                name: "stock_out_lines",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    StockOutId = table.Column<Guid>(type: "uuid", nullable: false),
                    CopyId = table.Column<Guid>(type: "uuid", nullable: false),
                    CopyBarcode = table.Column<string>(type: "character varying(30)", maxLength: 30, nullable: false),
                    TitleName = table.Column<string>(type: "character varying(255)", maxLength: 255, nullable: false),
                    ConditionGrade = table.Column<string>(type: "text", nullable: false),
                    ConditionNote = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true),
                    CostPrice = table.Column<long>(type: "bigint", nullable: false),
                    PreviousStatus = table.Column<string>(type: "text", nullable: false),
                    TargetStatus = table.Column<string>(type: "text", nullable: false),
                    LineReason = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_stock_out_lines", x => x.Id);
                    table.ForeignKey(
                        name: "FK_stock_out_lines_book_copies_CopyId",
                        column: x => x.CopyId,
                        principalTable: "book_copies",
                        principalColumn: "Id");
                    table.ForeignKey(
                        name: "FK_stock_out_lines_stock_outs_StockOutId",
                        column: x => x.StockOutId,
                        principalTable: "stock_outs",
                        principalColumn: "Id");
                });

            migrationBuilder.CreateIndex(
                name: "IX_approval_requests_DecidedBy",
                table: "approval_requests",
                column: "DecidedBy");

            migrationBuilder.CreateIndex(
                name: "IX_approval_requests_RequestedBy",
                table: "approval_requests",
                column: "RequestedBy");

            migrationBuilder.CreateIndex(
                name: "IX_approval_requests_RequestType_Status",
                table: "approval_requests",
                columns: new[] { "RequestType", "Status" });

            migrationBuilder.CreateIndex(
                name: "IX_approval_requests_SourceEntityType_SourceEntityId",
                table: "approval_requests",
                columns: new[] { "SourceEntityType", "SourceEntityId" });

            migrationBuilder.CreateIndex(
                name: "IX_inventory_count_lines_CopyId",
                table: "inventory_count_lines",
                column: "CopyId");

            migrationBuilder.CreateIndex(
                name: "IX_inventory_count_lines_CountId_CopyId",
                table: "inventory_count_lines",
                columns: new[] { "CountId", "CopyId" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_inventory_count_lines_ScannedBy",
                table: "inventory_count_lines",
                column: "ScannedBy");

            migrationBuilder.CreateIndex(
                name: "IX_inventory_counts_CategoryId",
                table: "inventory_counts",
                column: "CategoryId");

            migrationBuilder.CreateIndex(
                name: "IX_inventory_counts_ClosedBy",
                table: "inventory_counts",
                column: "ClosedBy");

            migrationBuilder.CreateIndex(
                name: "IX_inventory_counts_CountCode",
                table: "inventory_counts",
                column: "CountCode",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_inventory_counts_CreatedBy",
                table: "inventory_counts",
                column: "CreatedBy");

            migrationBuilder.CreateIndex(
                name: "IX_inventory_counts_SeriesId",
                table: "inventory_counts",
                column: "SeriesId");

            migrationBuilder.CreateIndex(
                name: "IX_stock_out_lines_CopyId",
                table: "stock_out_lines",
                column: "CopyId");

            migrationBuilder.CreateIndex(
                name: "IX_stock_out_lines_StockOutId_CopyId",
                table: "stock_out_lines",
                columns: new[] { "StockOutId", "CopyId" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_stock_outs_ApprovedBy",
                table: "stock_outs",
                column: "ApprovedBy");

            migrationBuilder.CreateIndex(
                name: "IX_stock_outs_Code",
                table: "stock_outs",
                column: "Code",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_stock_outs_ConfirmedBy",
                table: "stock_outs",
                column: "ConfirmedBy");

            migrationBuilder.CreateIndex(
                name: "IX_stock_outs_CreatedBy",
                table: "stock_outs",
                column: "CreatedBy");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "approval_requests");

            migrationBuilder.DropTable(
                name: "inventory_count_lines");

            migrationBuilder.DropTable(
                name: "stock_out_lines");

            migrationBuilder.DropTable(
                name: "inventory_counts");

            migrationBuilder.DropTable(
                name: "stock_outs");

            migrationBuilder.DropColumn(
                name: "DisplayTitle",
                table: "stock_receipt_lines");

            migrationBuilder.DropColumn(
                name: "ExpectedSellingPrice",
                table: "stock_receipt_lines");
        }
    }
}
