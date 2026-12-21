using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace backend.src.Data.Migrations
{
    /// <inheritdoc />
    public partial class ReplaceVietQrWithPayOs : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                UPDATE payments SET "Status" = 'EXPIRED'
                WHERE "Status" = 'PENDING' AND "QrReference" IS NOT NULL;
                UPDATE payment_webhook_events SET "MismatchReason" = 'INVALID_PAYMENT_STATE'
                WHERE "MismatchReason" = 'ACCOUNT_MISMATCH';
                """);

            migrationBuilder.DropIndex(
                name: "IX_payments_QrReference",
                table: "payments");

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
                name: "QrReference",
                table: "payments");

            migrationBuilder.DropColumn(
                name: "ExtractedQrReference",
                table: "payment_webhook_events");

            migrationBuilder.DropColumn(
                name: "QrExpiresAt",
                table: "payments");

            migrationBuilder.DropColumn(
                name: "QrBankName",
                table: "payments");

            migrationBuilder.AddColumn<DateTime>(
                name: "PayOsExpiresAt",
                table: "payments",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "PayOsPaymentLinkId",
                table: "payments",
                type: "character varying(120)",
                maxLength: 120,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "CheckoutUrl",
                table: "payments",
                type: "character varying(2048)",
                maxLength: 2048,
                nullable: true);

            migrationBuilder.AddColumn<long>(
                name: "PayOsOrderCode",
                table: "payments",
                type: "bigint",
                nullable: true);

            migrationBuilder.AddColumn<long>(
                name: "PayOsOrderCode",
                table: "payment_webhook_events",
                type: "bigint",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "PayOsPaymentLinkId",
                table: "payment_webhook_events",
                type: "character varying(120)",
                maxLength: 120,
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_payments_PayOsOrderCode",
                table: "payments",
                column: "PayOsOrderCode",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_payments_PayOsPaymentLinkId",
                table: "payments",
                column: "PayOsPaymentLinkId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_payments_PayOsOrderCode",
                table: "payments");

            migrationBuilder.DropIndex(
                name: "IX_payments_PayOsPaymentLinkId",
                table: "payments");

            migrationBuilder.DropColumn(
                name: "CheckoutUrl",
                table: "payments");

            migrationBuilder.DropColumn(
                name: "PayOsOrderCode",
                table: "payments");

            migrationBuilder.DropColumn(
                name: "PayOsOrderCode",
                table: "payment_webhook_events");

            migrationBuilder.DropColumn(
                name: "PayOsPaymentLinkId",
                table: "payment_webhook_events");

            migrationBuilder.DropColumn(
                name: "PayOsPaymentLinkId",
                table: "payments");

            migrationBuilder.DropColumn(
                name: "PayOsExpiresAt",
                table: "payments");

            migrationBuilder.AddColumn<string>(
                name: "QrBankName",
                table: "payments",
                type: "character varying(120)",
                maxLength: 120,
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "QrExpiresAt",
                table: "payments",
                type: "timestamp with time zone",
                nullable: true);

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
                name: "QrReference",
                table: "payments",
                type: "character varying(60)",
                maxLength: 60,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ExtractedQrReference",
                table: "payment_webhook_events",
                type: "character varying(16)",
                maxLength: 16,
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_payments_QrReference",
                table: "payments",
                column: "QrReference",
                unique: true);
        }
    }
}
