-- POS-HRM-API-IMPLEMENTATION-001
-- PostgreSQL schema migration for the POS / cash / HRM / PayOS implementation.
-- Target: the existing Cloud Bookstore database at migration
-- 20261125190809_AddHrmWaveBPayrollAndPayslips, schema public.
-- Run from app/backend with psql and ON_ERROR_STOP=1. This file is not applied
-- by ASP.NET Core or EF Core. It intentionally leaves __EFMigrationsHistory
-- unchanged; AppManualMigrations records this separately.
--
-- This script is additive except for replacing uq_cash_single_open with the
-- stricter one-open-or-pending invariant. It never deletes business records.
-- Legacy Returns.ReturnedAt is retained; ReceivedAt remains NULL for legacy
-- rows until application logic can distinguish intake time safely.

BEGIN;

SET LOCAL search_path = public;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '5min';

SELECT pg_advisory_xact_lock(hashtextextended('POS-HRM-API-IMPLEMENTATION-001', 0));

CREATE TABLE IF NOT EXISTS public."AppManualMigrations" (
    "MigrationId" character varying(150) NOT NULL,
    "AppliedAt" timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT "PK_AppManualMigrations" PRIMARY KEY ("MigrationId")
);

DO $migration$
DECLARE
    latest_migration text;
    existing_marker boolean;
    open_session_count bigint;
BEGIN
    IF current_schema() <> 'public' THEN
        RAISE EXCEPTION 'Expected schema public, got %', current_schema();
    END IF;

    IF to_regclass('public."__EFMigrationsHistory"') IS NULL THEN
        RAISE EXCEPTION 'EF migration history is missing; refusing to guess the database baseline';
    END IF;

    SELECT "MigrationId" INTO latest_migration
    FROM public."__EFMigrationsHistory"
    ORDER BY "MigrationId" DESC
    LIMIT 1;

    IF latest_migration IS DISTINCT FROM '20261125190809_AddHrmWaveBPayrollAndPayslips' THEN
        RAISE EXCEPTION 'Unexpected database baseline: %. Expected 20261125190809_AddHrmWaveBPayrollAndPayslips', latest_migration;
    END IF;

    IF to_regclass('public.cash_sessions') IS NULL
       OR to_regclass('public.book_copies') IS NULL
       OR to_regclass('public.sale_invoices') IS NULL
       OR to_regclass('public.sale_invoice_lines') IS NULL
       OR to_regclass('public.rental_slips') IS NULL
       OR to_regclass('public.rental_lines') IS NULL
       OR to_regclass('public.returns') IS NULL
       OR to_regclass('public.payments') IS NULL
       OR to_regclass('public.employee') IS NULL
       OR to_regclass('public.employee_work_records') IS NULL
       OR to_regclass('public.payroll_periods') IS NULL THEN
        RAISE EXCEPTION 'One or more required baseline tables are missing from public';
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM public."AppManualMigrations"
        WHERE "MigrationId" = 'POS-HRM-API-IMPLEMENTATION-001'
    ) INTO existing_marker;
    IF existing_marker THEN
        RAISE EXCEPTION 'POS-HRM-API-IMPLEMENTATION-001 is already recorded as applied';
    END IF;

    SELECT count(*) INTO open_session_count
    FROM public.cash_sessions WHERE "Status" <> 'CLOSED';
    IF open_session_count > 1 THEN
        RAISE EXCEPTION 'Found % cash sessions not CLOSED; resolve and audit these before migration', open_session_count;
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.sale_invoice_lines sale_line
        JOIN public.rental_lines rental_line ON rental_line."CopyId" = sale_line."CopyId"
        WHERE sale_line."Status" = 'ACTIVE'
          AND rental_line."Status" IN ('PENDING_DEPOSIT', 'RENTING')
    ) THEN
        RAISE EXCEPTION 'A copy is active in both sale and rental; resolve the cross-channel conflict before migration';
    END IF;
END
$migration$;

-- Shared command idempotency. Store a hash and resource reference, never a raw
-- request body or response that might contain customer or payment data.
CREATE TABLE public.pos_command_idempotency (
    "Id" uuid NOT NULL DEFAULT gen_random_uuid(),
    "ActorId" uuid NOT NULL,
    "Operation" character varying(100) NOT NULL,
    "IdempotencyKey" character varying(120) NOT NULL,
    "RequestSha256" character varying(64) NOT NULL,
    "ResourceType" character varying(80),
    "ResourceId" uuid,
    "CreatedAt" timestamp with time zone NOT NULL DEFAULT now(),
    "CompletedAt" timestamp with time zone,
    CONSTRAINT "PK_pos_command_idempotency" PRIMARY KEY ("Id"),
    CONSTRAINT "FK_pos_command_idempotency_employee_ActorId" FOREIGN KEY ("ActorId") REFERENCES public.employee ("Id") ON DELETE RESTRICT,
    CONSTRAINT "UQ_pos_command_idempotency_actor_operation_key" UNIQUE ("ActorId", "Operation", "IdempotencyKey"),
    CONSTRAINT "CK_pos_command_idempotency_hash" CHECK ("RequestSha256" ~ '^[0-9a-f]{64}$')
);

-- One row per actively claimed physical copy across sale and rental.
CREATE TABLE public.book_copy_reservations (
    "CopyId" uuid NOT NULL,
    "OwnerType" character varying(30) NOT NULL,
    "OwnerId" uuid NOT NULL,
    "ExpiresAt" timestamp with time zone,
    "Version" bigint NOT NULL DEFAULT 1,
    "ClaimedBy" uuid NOT NULL,
    "ClaimedAt" timestamp with time zone NOT NULL DEFAULT now(),
    "LegacyHold" boolean NOT NULL DEFAULT false,
    CONSTRAINT "PK_book_copy_reservations" PRIMARY KEY ("CopyId"),
    CONSTRAINT "FK_book_copy_reservations_book_copies_CopyId" FOREIGN KEY ("CopyId") REFERENCES public.book_copies ("Id") ON DELETE RESTRICT,
    CONSTRAINT "FK_book_copy_reservations_employee_ClaimedBy" FOREIGN KEY ("ClaimedBy") REFERENCES public.employee ("Id") ON DELETE RESTRICT,
    CONSTRAINT "CK_book_copy_reservations_owner_type" CHECK ("OwnerType" IN ('SALE', 'RENTAL')),
    CONSTRAINT "CK_book_copy_reservations_version" CHECK ("Version" > 0),
    CONSTRAINT "CK_book_copy_reservations_expiry" CHECK (("LegacyHold" AND "ExpiresAt" IS NULL) OR (NOT "LegacyHold" AND "ExpiresAt" IS NOT NULL))
);
CREATE INDEX ix_book_copy_reservations_owner ON public.book_copy_reservations ("OwnerType", "OwnerId");
CREATE INDEX ix_book_copy_reservations_expiry ON public.book_copy_reservations ("ExpiresAt");

-- Existing drafts have no accepted expiry policy. Preserve their copy claims
-- until staff explicitly resumes or cancels the legacy document.
INSERT INTO public.book_copy_reservations ("CopyId", "OwnerType", "OwnerId", "ExpiresAt", "ClaimedBy", "ClaimedAt", "LegacyHold")
SELECT line."CopyId", 'SALE', invoice."Id", NULL, invoice."CreatedBy", invoice."CreatedAt", true
FROM public.sale_invoice_lines line
JOIN public.sale_invoices invoice ON invoice."Id" = line."InvoiceId"
WHERE invoice."Status" = 'DRAFT' AND line."Status" = 'ACTIVE';

INSERT INTO public.book_copy_reservations ("CopyId", "OwnerType", "OwnerId", "ExpiresAt", "ClaimedBy", "ClaimedAt", "LegacyHold")
SELECT line."CopyId", 'RENTAL', slip."Id", NULL, slip."CreatedBy", slip."CreatedAt", true
FROM public.rental_lines line
JOIN public.rental_slips slip ON slip."Id" = line."SlipId"
WHERE slip."Status" IN ('DRAFT', 'AWAITING_DEPOSIT')
  AND line."Status" = 'PENDING_DEPOSIT';

ALTER TABLE public.sale_invoices
    ADD COLUMN "Version" bigint NOT NULL DEFAULT 1,
    ADD COLUMN "TierSnapshot" jsonb,
    ADD COLUMN "PolicySnapshot" jsonb;
ALTER TABLE public.rental_slips
    ADD COLUMN "Version" bigint NOT NULL DEFAULT 1,
    ADD COLUMN "PolicySnapshot" jsonb;
ALTER TABLE public.rental_lines
    ADD COLUMN "Version" bigint NOT NULL DEFAULT 1,
    ADD COLUMN "AssessmentRevision" integer NOT NULL DEFAULT 0;
ALTER TABLE public.returns
    ADD COLUMN "Version" bigint NOT NULL DEFAULT 1,
    ADD COLUMN "ReceivedAt" timestamp with time zone,
    ADD COLUMN "QuoteRevision" integer NOT NULL DEFAULT 0;
ALTER TABLE public.cash_sessions
    ADD COLUMN "Version" bigint NOT NULL DEFAULT 1;
ALTER TABLE public.employee_work_records
    ADD COLUMN "Version" bigint NOT NULL DEFAULT 1;
ALTER TABLE public.payroll_periods
    ADD COLUMN "AttendancePeriodId" uuid;

-- Intake is explicit per rental line; LOST needs no physical barcode scan.
CREATE TABLE public.return_line_intakes (
    "Id" uuid NOT NULL DEFAULT gen_random_uuid(),
    "ReturnId" uuid NOT NULL,
    "RentalLineId" uuid NOT NULL,
    "Disposition" character varying(20) NOT NULL,
    "ScannedBarcode" character varying(30),
    "RecordedBy" uuid NOT NULL,
    "RecordedAt" timestamp with time zone NOT NULL DEFAULT now(),
    "Version" bigint NOT NULL DEFAULT 1,
    CONSTRAINT "PK_return_line_intakes" PRIMARY KEY ("Id"),
    CONSTRAINT "FK_return_line_intakes_returns_ReturnId" FOREIGN KEY ("ReturnId") REFERENCES public.returns ("Id") ON DELETE RESTRICT,
    CONSTRAINT "FK_return_line_intakes_rental_lines_RentalLineId" FOREIGN KEY ("RentalLineId") REFERENCES public.rental_lines ("Id") ON DELETE RESTRICT,
    CONSTRAINT "FK_return_line_intakes_employee_RecordedBy" FOREIGN KEY ("RecordedBy") REFERENCES public.employee ("Id") ON DELETE RESTRICT,
    CONSTRAINT "UQ_return_line_intakes_return_line" UNIQUE ("ReturnId", "RentalLineId"),
    CONSTRAINT "CK_return_line_intakes_disposition" CHECK ("Disposition" IN ('RETURNED', 'LOST')),
    CONSTRAINT "CK_return_line_intakes_scan" CHECK (("Disposition" = 'LOST') OR "ScannedBarcode" IS NOT NULL)
);

-- Immutable assessment revisions and approvals bind to the exact revision.
CREATE TABLE public.return_line_assessments (
    "Id" uuid NOT NULL DEFAULT gen_random_uuid(),
    "ReturnId" uuid NOT NULL,
    "RentalLineId" uuid NOT NULL,
    "Revision" integer NOT NULL,
    "CopyCondition" character varying(30),
    "DamageLevelId" uuid,
    "ProposedPenalty" bigint NOT NULL DEFAULT 0,
    "Note" text,
    "EvidenceIntentId" uuid,
    "RecordedBy" uuid NOT NULL,
    "RecordedAt" timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT "PK_return_line_assessments" PRIMARY KEY ("Id"),
    CONSTRAINT "FK_return_line_assessments_returns_ReturnId" FOREIGN KEY ("ReturnId") REFERENCES public.returns ("Id") ON DELETE RESTRICT,
    CONSTRAINT "FK_return_line_assessments_rental_lines_RentalLineId" FOREIGN KEY ("RentalLineId") REFERENCES public.rental_lines ("Id") ON DELETE RESTRICT,
    CONSTRAINT "FK_return_line_assessments_damage_levels_DamageLevelId" FOREIGN KEY ("DamageLevelId") REFERENCES public.damage_levels ("Id") ON DELETE RESTRICT,
    CONSTRAINT "FK_return_line_assessments_upload_intents_EvidenceIntentId" FOREIGN KEY ("EvidenceIntentId") REFERENCES public.upload_intents ("Id") ON DELETE RESTRICT,
    CONSTRAINT "FK_return_line_assessments_employee_RecordedBy" FOREIGN KEY ("RecordedBy") REFERENCES public.employee ("Id") ON DELETE RESTRICT,
    CONSTRAINT "UQ_return_line_assessments_revision" UNIQUE ("RentalLineId", "Revision"),
    CONSTRAINT "CK_return_line_assessments_amount" CHECK ("ProposedPenalty" >= 0)
);

CREATE TABLE public.damage_penalty_approval_requests (
    "Id" uuid NOT NULL DEFAULT gen_random_uuid(),
    "ReturnId" uuid NOT NULL,
    "RentalLineId" uuid NOT NULL,
    "AssessmentRevision" integer NOT NULL,
    "ProposedAmount" bigint NOT NULL,
    "Status" character varying(20) NOT NULL DEFAULT 'PENDING',
    "RequestedBy" uuid NOT NULL,
    "RequestedAt" timestamp with time zone NOT NULL DEFAULT now(),
    "DecidedBy" uuid,
    "DecidedAt" timestamp with time zone,
    "DecisionReason" text,
    "Version" bigint NOT NULL DEFAULT 1,
    CONSTRAINT "PK_damage_penalty_approval_requests" PRIMARY KEY ("Id"),
    CONSTRAINT "FK_damage_penalty_approval_requests_returns_ReturnId" FOREIGN KEY ("ReturnId") REFERENCES public.returns ("Id") ON DELETE RESTRICT,
    CONSTRAINT "FK_damage_penalty_approval_requests_rental_lines_RentalLineId" FOREIGN KEY ("RentalLineId") REFERENCES public.rental_lines ("Id") ON DELETE RESTRICT,
    CONSTRAINT "FK_damage_penalty_approval_requests_requester" FOREIGN KEY ("RequestedBy") REFERENCES public.employee ("Id") ON DELETE RESTRICT,
    CONSTRAINT "FK_damage_penalty_approval_requests_decider" FOREIGN KEY ("DecidedBy") REFERENCES public.employee ("Id") ON DELETE RESTRICT,
    CONSTRAINT "CK_damage_penalty_approval_amount" CHECK ("ProposedAmount" >= 0),
    CONSTRAINT "CK_damage_penalty_approval_status" CHECK ("Status" IN ('PENDING', 'APPROVED', 'REJECTED', 'INVALIDATED'))
);
CREATE INDEX ix_damage_penalty_approval_return_status ON public.damage_penalty_approval_requests ("ReturnId", "Status");

CREATE TABLE public.return_quotes (
    "Id" uuid NOT NULL DEFAULT gen_random_uuid(),
    "ReturnId" uuid NOT NULL,
    "Revision" integer NOT NULL,
    "AssessmentRevisionHash" character varying(64) NOT NULL,
    "Breakdown" jsonb NOT NULL,
    "RefundAmount" bigint NOT NULL DEFAULT 0,
    "AdditionalAmount" bigint NOT NULL DEFAULT 0,
    "ExpiresAt" timestamp with time zone NOT NULL,
    "CreatedBy" uuid NOT NULL,
    "CreatedAt" timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT "PK_return_quotes" PRIMARY KEY ("Id"),
    CONSTRAINT "FK_return_quotes_returns_ReturnId" FOREIGN KEY ("ReturnId") REFERENCES public.returns ("Id") ON DELETE RESTRICT,
    CONSTRAINT "FK_return_quotes_employee_CreatedBy" FOREIGN KEY ("CreatedBy") REFERENCES public.employee ("Id") ON DELETE RESTRICT,
    CONSTRAINT "UQ_return_quotes_return_revision" UNIQUE ("ReturnId", "Revision"),
    CONSTRAINT "CK_return_quotes_amounts" CHECK ("RefundAmount" >= 0 AND "AdditionalAmount" >= 0 AND NOT ("RefundAmount" > 0 AND "AdditionalAmount" > 0)),
    CONSTRAINT "CK_return_quotes_hash" CHECK ("AssessmentRevisionHash" ~ '^[0-9a-f]{64}$')
);

CREATE TABLE public.return_settlements (
    "Id" uuid NOT NULL DEFAULT gen_random_uuid(),
    "ReturnId" uuid NOT NULL,
    "QuoteId" uuid NOT NULL,
    "Status" character varying(30) NOT NULL,
    "RefundMethod" character varying(30),
    "ExternalReference" character varying(120),
    "EvidenceIntentId" uuid,
    "IdempotencyKey" character varying(120) NOT NULL,
    "SettledBy" uuid NOT NULL,
    "SettledAt" timestamp with time zone,
    "CreatedAt" timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT "PK_return_settlements" PRIMARY KEY ("Id"),
    CONSTRAINT "FK_return_settlements_returns_ReturnId" FOREIGN KEY ("ReturnId") REFERENCES public.returns ("Id") ON DELETE RESTRICT,
    CONSTRAINT "FK_return_settlements_quotes_QuoteId" FOREIGN KEY ("QuoteId") REFERENCES public.return_quotes ("Id") ON DELETE RESTRICT,
    CONSTRAINT "FK_return_settlements_evidence_EvidenceIntentId" FOREIGN KEY ("EvidenceIntentId") REFERENCES public.upload_intents ("Id") ON DELETE RESTRICT,
    CONSTRAINT "FK_return_settlements_employee_SettledBy" FOREIGN KEY ("SettledBy") REFERENCES public.employee ("Id") ON DELETE RESTRICT,
    CONSTRAINT "UQ_return_settlements_return" UNIQUE ("ReturnId"),
    CONSTRAINT "UQ_return_settlements_idempotency" UNIQUE ("IdempotencyKey"),
    CONSTRAINT "CK_return_settlements_status" CHECK ("Status" IN ('AWAITING_PAYMENT', 'AWAITING_EXTERNAL_REFUND', 'SETTLED'))
);

-- A reversal request preserves the paid invoice and snapshots each approved
-- line. Execution references the existing payment ledger; no payout is sent.
CREATE TABLE public.sale_reversal_requests (
    "Id" uuid NOT NULL DEFAULT gen_random_uuid(),
    "InvoiceId" uuid NOT NULL,
    "Status" character varying(20) NOT NULL DEFAULT 'PENDING',
    "Reason" text NOT NULL,
    "IdempotencyKey" character varying(120) NOT NULL,
    "RequestedBy" uuid NOT NULL,
    "RequestedAt" timestamp with time zone NOT NULL DEFAULT now(),
    "DecidedBy" uuid,
    "DecidedAt" timestamp with time zone,
    "DecisionReason" text,
    "ExecutedAt" timestamp with time zone,
    "Version" bigint NOT NULL DEFAULT 1,
    CONSTRAINT "PK_sale_reversal_requests" PRIMARY KEY ("Id"),
    CONSTRAINT "FK_sale_reversal_requests_sale_invoices_InvoiceId" FOREIGN KEY ("InvoiceId") REFERENCES public.sale_invoices ("Id") ON DELETE RESTRICT,
    CONSTRAINT "FK_sale_reversal_requests_requester" FOREIGN KEY ("RequestedBy") REFERENCES public.employee ("Id") ON DELETE RESTRICT,
    CONSTRAINT "FK_sale_reversal_requests_decider" FOREIGN KEY ("DecidedBy") REFERENCES public.employee ("Id") ON DELETE RESTRICT,
    CONSTRAINT "UQ_sale_reversal_requests_idempotency" UNIQUE ("IdempotencyKey"),
    CONSTRAINT "CK_sale_reversal_requests_status" CHECK ("Status" IN ('PENDING', 'APPROVED', 'REJECTED', 'EXECUTED', 'INVALIDATED'))
);

CREATE TABLE public.sale_reversal_lines (
    "Id" uuid NOT NULL DEFAULT gen_random_uuid(),
    "RequestId" uuid NOT NULL,
    "SaleInvoiceLineId" uuid NOT NULL,
    "RefundAmount" bigint NOT NULL,
    "ExecutedAt" timestamp with time zone,
    CONSTRAINT "PK_sale_reversal_lines" PRIMARY KEY ("Id"),
    CONSTRAINT "FK_sale_reversal_lines_requests_RequestId" FOREIGN KEY ("RequestId") REFERENCES public.sale_reversal_requests ("Id") ON DELETE RESTRICT,
    CONSTRAINT "FK_sale_reversal_lines_invoice_lines_SaleInvoiceLineId" FOREIGN KEY ("SaleInvoiceLineId") REFERENCES public.sale_invoice_lines ("Id") ON DELETE RESTRICT,
    CONSTRAINT "UQ_sale_reversal_lines_request_line" UNIQUE ("RequestId", "SaleInvoiceLineId"),
    CONSTRAINT "CK_sale_reversal_lines_amount" CHECK ("RefundAmount" >= 0)
);
CREATE INDEX ix_sale_reversal_requests_invoice_status ON public.sale_reversal_requests ("InvoiceId", "Status");

ALTER TABLE public.payments
    ADD COLUMN "SaleReversalRequestId" uuid,
    ADD COLUMN "Provider" character varying(30),
    ADD COLUMN "ProviderOrderCode" bigint,
    ADD COLUMN "ProviderPaymentLinkId" character varying(100),
    ADD COLUMN "CheckoutUrl" text,
    ADD COLUMN "QrPayload" text,
    ADD COLUMN "Currency" character varying(3) NOT NULL DEFAULT 'VND',
    ADD COLUMN "SourceVersion" bigint;
ALTER TABLE public.payments
    ADD CONSTRAINT "FK_payments_sale_reversal_requests_SaleReversalRequestId"
    FOREIGN KEY ("SaleReversalRequestId") REFERENCES public.sale_reversal_requests ("Id") ON DELETE RESTRICT;
CREATE UNIQUE INDEX ux_payments_provider_order_code
    ON public.payments ("Provider", "ProviderOrderCode")
    WHERE "Provider" IS NOT NULL AND "ProviderOrderCode" IS NOT NULL;
CREATE INDEX ix_payments_provider_link_id
    ON public.payments ("Provider", "ProviderPaymentLinkId")
    WHERE "ProviderPaymentLinkId" IS NOT NULL;

CREATE TABLE public.payos_webhook_inbox (
    "Id" uuid NOT NULL DEFAULT gen_random_uuid(),
    "ProviderReference" character varying(120) NOT NULL,
    "ProviderOrderCode" bigint NOT NULL,
    "ProviderPaymentLinkId" character varying(100),
    "Amount" bigint NOT NULL,
    "Currency" character varying(3) NOT NULL,
    "SignatureValid" boolean NOT NULL,
    "PayloadSha256" character varying(64) NOT NULL,
    "RedactedPayload" jsonb NOT NULL,
    "ReceivedAt" timestamp with time zone NOT NULL DEFAULT now(),
    "ProcessingStatus" character varying(30) NOT NULL DEFAULT 'RECEIVED',
    "AttemptCount" integer NOT NULL DEFAULT 0,
    "LastError" text,
    "ProcessedAt" timestamp with time zone,
    CONSTRAINT "PK_payos_webhook_inbox" PRIMARY KEY ("Id"),
    CONSTRAINT "UQ_payos_webhook_provider_reference" UNIQUE ("ProviderReference"),
    CONSTRAINT "CK_payos_webhook_amount" CHECK ("Amount" > 0),
    CONSTRAINT "CK_payos_webhook_payload_hash" CHECK ("PayloadSha256" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "CK_payos_webhook_status" CHECK ("ProcessingStatus" IN ('RECEIVED', 'PROCESSED', 'RECONCILIATION_REQUIRED', 'RETRY'))
);
CREATE INDEX ix_payos_webhook_order_received ON public.payos_webhook_inbox ("ProviderOrderCode", "ReceivedAt");

CREATE TABLE public.cash_session_counts (
    "Id" uuid NOT NULL DEFAULT gen_random_uuid(),
    "CashSessionId" uuid NOT NULL,
    "Denomination" bigint NOT NULL,
    "Quantity" integer NOT NULL,
    "RecordedBy" uuid NOT NULL,
    "RecordedAt" timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT "PK_cash_session_counts" PRIMARY KEY ("Id"),
    CONSTRAINT "FK_cash_session_counts_cash_sessions_CashSessionId" FOREIGN KEY ("CashSessionId") REFERENCES public.cash_sessions ("Id") ON DELETE RESTRICT,
    CONSTRAINT "FK_cash_session_counts_employee_RecordedBy" FOREIGN KEY ("RecordedBy") REFERENCES public.employee ("Id") ON DELETE RESTRICT,
    CONSTRAINT "UQ_cash_session_counts_session_denomination" UNIQUE ("CashSessionId", "Denomination"),
    CONSTRAINT "CK_cash_session_counts_denomination" CHECK ("Denomination" > 0),
    CONSTRAINT "CK_cash_session_counts_quantity" CHECK ("Quantity" >= 0)
);

CREATE TABLE public.hr_rosters (
    "Id" uuid NOT NULL DEFAULT gen_random_uuid(),
    "WeekStart" date NOT NULL,
    "Status" character varying(20) NOT NULL DEFAULT 'DRAFT',
    "Version" bigint NOT NULL DEFAULT 1,
    "CreatedBy" uuid NOT NULL,
    "CreatedAt" timestamp with time zone NOT NULL DEFAULT now(),
    "PublishedBy" uuid,
    "PublishedAt" timestamp with time zone,
    CONSTRAINT "PK_hr_rosters" PRIMARY KEY ("Id"),
    CONSTRAINT "FK_hr_rosters_creator" FOREIGN KEY ("CreatedBy") REFERENCES public.employee ("Id") ON DELETE RESTRICT,
    CONSTRAINT "FK_hr_rosters_publisher" FOREIGN KEY ("PublishedBy") REFERENCES public.employee ("Id") ON DELETE RESTRICT,
    CONSTRAINT "UQ_hr_rosters_week" UNIQUE ("WeekStart"),
    CONSTRAINT "CK_hr_rosters_week_start" CHECK (extract(isodow FROM "WeekStart") = 1),
    CONSTRAINT "CK_hr_rosters_status" CHECK ("Status" IN ('DRAFT', 'PUBLISHED', 'CANCELLED'))
);

CREATE TABLE public.hr_shift_slots (
    "Id" uuid NOT NULL DEFAULT gen_random_uuid(),
    "RosterId" uuid NOT NULL,
    "WorkDate" date NOT NULL,
    "ShiftNo" smallint NOT NULL,
    "StartsAt" timestamp with time zone NOT NULL,
    "EndsAt" timestamp with time zone NOT NULL,
    "RequiredStaff" smallint NOT NULL DEFAULT 1,
    "Version" bigint NOT NULL DEFAULT 1,
    CONSTRAINT "PK_hr_shift_slots" PRIMARY KEY ("Id"),
    CONSTRAINT "FK_hr_shift_slots_rosters_RosterId" FOREIGN KEY ("RosterId") REFERENCES public.hr_rosters ("Id") ON DELETE RESTRICT,
    CONSTRAINT "UQ_hr_shift_slots_roster_date_shift" UNIQUE ("RosterId", "WorkDate", "ShiftNo"),
    CONSTRAINT "CK_hr_shift_slots_time" CHECK ("EndsAt" > "StartsAt"),
    CONSTRAINT "CK_hr_shift_slots_required_staff" CHECK ("RequiredStaff" > 0)
);
CREATE INDEX ix_hr_shift_slots_interval ON public.hr_shift_slots ("StartsAt", "EndsAt");

CREATE TABLE public.hr_shift_assignments (
    "Id" uuid NOT NULL DEFAULT gen_random_uuid(),
    "SlotId" uuid NOT NULL,
    "EmployeeId" uuid NOT NULL,
    "Status" character varying(20) NOT NULL DEFAULT 'ASSIGNED',
    "Version" bigint NOT NULL DEFAULT 1,
    "AssignedBy" uuid NOT NULL,
    "AssignedAt" timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT "PK_hr_shift_assignments" PRIMARY KEY ("Id"),
    CONSTRAINT "FK_hr_shift_assignments_slots_SlotId" FOREIGN KEY ("SlotId") REFERENCES public.hr_shift_slots ("Id") ON DELETE RESTRICT,
    CONSTRAINT "FK_hr_shift_assignments_employee_EmployeeId" FOREIGN KEY ("EmployeeId") REFERENCES public.employee ("Id") ON DELETE RESTRICT,
    CONSTRAINT "FK_hr_shift_assignments_employee_AssignedBy" FOREIGN KEY ("AssignedBy") REFERENCES public.employee ("Id") ON DELETE RESTRICT,
    CONSTRAINT "UQ_hr_shift_assignments_slot_employee" UNIQUE ("SlotId", "EmployeeId"),
    CONSTRAINT "CK_hr_shift_assignments_status" CHECK ("Status" IN ('ASSIGNED', 'CANCELLED'))
);
CREATE INDEX ix_hr_shift_assignments_employee ON public.hr_shift_assignments ("EmployeeId", "SlotId");

ALTER TABLE public.employee_work_records
    ADD COLUMN "RosterAssignmentId" uuid;
ALTER TABLE public.employee_work_records
    ADD CONSTRAINT "FK_work_records_roster_assignment"
    FOREIGN KEY ("RosterAssignmentId") REFERENCES public.hr_shift_assignments ("Id") ON DELETE RESTRICT;
CREATE UNIQUE INDEX ux_employee_work_records_roster_assignment
    ON public.employee_work_records ("RosterAssignmentId")
    WHERE "RosterAssignmentId" IS NOT NULL;

CREATE TABLE public.attendance_periods (
    "Id" uuid NOT NULL DEFAULT gen_random_uuid(),
    "PeriodKey" character varying(7) NOT NULL,
    "StartsOn" date NOT NULL,
    "EndsOn" date NOT NULL,
    "Status" character varying(20) NOT NULL DEFAULT 'OPEN',
    "Version" bigint NOT NULL DEFAULT 1,
    "LockedBy" uuid,
    "LockedAt" timestamp with time zone,
    "SnapshotSha256" character varying(64),
    "CreatedAt" timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT "PK_attendance_periods" PRIMARY KEY ("Id"),
    CONSTRAINT "FK_attendance_periods_employee_LockedBy" FOREIGN KEY ("LockedBy") REFERENCES public.employee ("Id") ON DELETE RESTRICT,
    CONSTRAINT "UQ_attendance_periods_period_key" UNIQUE ("PeriodKey"),
    CONSTRAINT "CK_attendance_periods_dates" CHECK ("EndsOn" >= "StartsOn"),
    CONSTRAINT "CK_attendance_periods_status" CHECK ("Status" IN ('OPEN', 'LOCKED')),
    CONSTRAINT "CK_attendance_periods_hash" CHECK ("SnapshotSha256" IS NULL OR "SnapshotSha256" ~ '^[0-9a-f]{64}$')
);

CREATE TABLE public.attendance_period_records (
    "Id" uuid NOT NULL DEFAULT gen_random_uuid(),
    "AttendancePeriodId" uuid NOT NULL,
    "WorkRecordId" uuid NOT NULL,
    "RecordVersion" bigint NOT NULL,
    "Snapshot" jsonb NOT NULL,
    "CapturedAt" timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT "PK_attendance_period_records" PRIMARY KEY ("Id"),
    CONSTRAINT "FK_attendance_period_records_periods_AttendancePeriodId" FOREIGN KEY ("AttendancePeriodId") REFERENCES public.attendance_periods ("Id") ON DELETE RESTRICT,
    CONSTRAINT "FK_attendance_period_records_work_records_WorkRecordId" FOREIGN KEY ("WorkRecordId") REFERENCES public.employee_work_records ("Id") ON DELETE RESTRICT,
    CONSTRAINT "UQ_attendance_period_records_period_record" UNIQUE ("AttendancePeriodId", "WorkRecordId")
);

ALTER TABLE public.payroll_periods
    ADD CONSTRAINT "FK_payroll_periods_attendance_periods_AttendancePeriodId"
    FOREIGN KEY ("AttendancePeriodId") REFERENCES public.attendance_periods ("Id") ON DELETE RESTRICT;

-- Enforce one unfinished cash session across OPEN and variance-pending states.
DO $cash_index$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_indexes
        WHERE schemaname = 'public'
          AND indexname = 'uq_cash_single_open'
          AND indexdef LIKE '%USING btree ((true)) WHERE%'
    ) THEN
        DROP INDEX IF EXISTS public.uq_cash_single_open;
        CREATE UNIQUE INDEX uq_cash_single_open
            ON public.cash_sessions ((true))
            WHERE "Status" <> 'CLOSED';
    END IF;
END
$cash_index$;

INSERT INTO public."AppManualMigrations" ("MigrationId")
VALUES ('POS-HRM-API-IMPLEMENTATION-001');

COMMIT;
