using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace backend.src.Data.Migrations
{
    /// <inheritdoc />
    public partial class SnapshotVietQrBeneficiary : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "QrAccountHolder",
                table: "payments",
                type: "character varying(25)",
                maxLength: 25,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "QrAccountNo",
                table: "payments",
                type: "character varying(19)",
                maxLength: 19,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "QrBankBin",
                table: "payments",
                type: "character varying(6)",
                maxLength: 6,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "QrBankName",
                table: "payments",
                type: "character varying(120)",
                maxLength: 120,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ExtractedQrReference",
                table: "payment_webhook_events",
                type: "character varying(16)",
                maxLength: 16,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "TransferContent",
                table: "payment_webhook_events",
                type: "character varying(500)",
                maxLength: 500,
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "QrAccountHolder",
                table: "payments");

            migrationBuilder.DropColumn(
                name: "QrAccountNo",
                table: "payments");

            migrationBuilder.DropColumn(
                name: "QrBankBin",
                table: "payments");

            migrationBuilder.DropColumn(
                name: "QrBankName",
                table: "payments");

            migrationBuilder.DropColumn(
                name: "ExtractedQrReference",
                table: "payment_webhook_events");

            migrationBuilder.DropColumn(
                name: "TransferContent",
                table: "payment_webhook_events");
        }
    }
}
