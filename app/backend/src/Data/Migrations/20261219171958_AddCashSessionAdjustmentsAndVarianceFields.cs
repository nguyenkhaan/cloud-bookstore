using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace backend.src.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddCashSessionAdjustmentsAndVarianceFields : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateSequence(
                name: "seq_cash_adjustment_no");

            migrationBuilder.AddColumn<string>(
                name: "VarianceApprovalNote",
                table: "cash_sessions",
                type: "character varying(500)",
                maxLength: 500,
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "VarianceApprovedAt",
                table: "cash_sessions",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "VarianceDecision",
                table: "cash_sessions",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "VarianceSubmittedAt",
                table: "cash_sessions",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "cash_session_adjustments",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    AdjustmentNo = table.Column<string>(type: "character varying(24)", maxLength: 24, nullable: false),
                    IdempotencyKey = table.Column<string>(type: "character varying(80)", maxLength: 80, nullable: true),
                    CashSessionId = table.Column<Guid>(type: "uuid", nullable: false),
                    Direction = table.Column<string>(type: "text", nullable: false),
                    Amount = table.Column<long>(type: "bigint", nullable: false),
                    Reason = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: false),
                    Status = table.Column<string>(type: "text", nullable: false, defaultValue: "PENDING_APPROVAL"),
                    IsPostClose = table.Column<bool>(type: "boolean", nullable: false),
                    RequestedBy = table.Column<Guid>(type: "uuid", nullable: false),
                    RequestedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false, defaultValueSql: "now()"),
                    ReviewedBy = table.Column<Guid>(type: "uuid", nullable: true),
                    ReviewedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    ReviewNote = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_cash_session_adjustments", x => x.Id);
                    table.ForeignKey(
                        name: "FK_cash_session_adjustments_cash_sessions_CashSessionId",
                        column: x => x.CashSessionId,
                        principalTable: "cash_sessions",
                        principalColumn: "Id");
                    table.ForeignKey(
                        name: "FK_cash_session_adjustments_employee_RequestedBy",
                        column: x => x.RequestedBy,
                        principalTable: "employee",
                        principalColumn: "Id");
                    table.ForeignKey(
                        name: "FK_cash_session_adjustments_employee_ReviewedBy",
                        column: x => x.ReviewedBy,
                        principalTable: "employee",
                        principalColumn: "Id");
                });

            migrationBuilder.CreateIndex(
                name: "IX_cash_session_adjustments_AdjustmentNo",
                table: "cash_session_adjustments",
                column: "AdjustmentNo",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_cash_session_adjustments_CashSessionId",
                table: "cash_session_adjustments",
                column: "CashSessionId");

            migrationBuilder.CreateIndex(
                name: "IX_cash_session_adjustments_IdempotencyKey",
                table: "cash_session_adjustments",
                column: "IdempotencyKey",
                unique: true,
                filter: "\"IdempotencyKey\" IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "IX_cash_session_adjustments_RequestedBy",
                table: "cash_session_adjustments",
                column: "RequestedBy");

            migrationBuilder.CreateIndex(
                name: "IX_cash_session_adjustments_ReviewedBy",
                table: "cash_session_adjustments",
                column: "ReviewedBy");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "cash_session_adjustments");

            migrationBuilder.DropColumn(
                name: "VarianceApprovalNote",
                table: "cash_sessions");

            migrationBuilder.DropColumn(
                name: "VarianceApprovedAt",
                table: "cash_sessions");

            migrationBuilder.DropColumn(
                name: "VarianceDecision",
                table: "cash_sessions");

            migrationBuilder.DropColumn(
                name: "VarianceSubmittedAt",
                table: "cash_sessions");

            migrationBuilder.DropSequence(
                name: "seq_cash_adjustment_no");
        }
    }
}
