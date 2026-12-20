using backend.src.Data;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.CashSessionDto;
using backend.src.Exceptions;
using backend.src.Helpers;
using backend.src.Models;
using backend.src.Models.Enums;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace backend.src.Services;

public sealed class CashSessionService(AppDbContext db, AuditLogService audit, TimeProvider clock)
{
    private static readonly long[] Denominations = [500000, 200000, 100000, 50000, 20000, 10000, 5000, 2000, 1000];

    public async Task<CurrentCashSessionResponse> GetCurrentAsync(CancellationToken ct = default)
    {
        var active = await db.CashSessions.AsNoTracking().SingleOrDefaultAsync(x => x.Status != CashSessionStatus.CLOSED, ct);
        if (active is not null) return new(true, await GetByIdAsync(active.Id, ct), null);
        var last = await db.CashSessions.AsNoTracking().Where(x => x.Status == CashSessionStatus.CLOSED)
            .OrderByDescending(x => x.ClosedAt).ThenByDescending(x => x.Id).Take(1).ToListAsync(ct);
        return new(false, null, (await MapSummariesAsync(last, ct)).SingleOrDefault());
    }

    public async Task<CashSessionListResponse> ListAsync(
        CashSessionStatus? status = null, int page = 1, int pageSize = 20, CancellationToken ct = default)
    {
        (page, pageSize) = NormalizePage(page, pageSize);
        var query = db.CashSessions.AsNoTracking().AsQueryable();
        if (status.HasValue) query = query.Where(x => x.Status == status);
        var total = await query.CountAsync(ct);
        var sessions = await query.OrderByDescending(x => x.OpenedAt).ThenByDescending(x => x.Id)
            .Skip((page - 1) * pageSize).Take(pageSize).ToListAsync(ct);
        return new(page, pageSize, total, await MapSummariesAsync(sessions, ct));
    }

    public async Task<CashSessionDetailResponse> GetByIdAsync(Guid id, CancellationToken ct = default)
    {
        var session = await db.CashSessions.AsNoTracking().SingleOrDefaultAsync(x => x.Id == id, ct)
            ?? throw MissingSession();
        var summary = (await MapSummariesAsync([session], ct)).Single();
        var adjustments = await db.CashSessionAdjustments.AsNoTracking().Where(x => x.CashSessionId == id)
            .OrderByDescending(x => x.RequestedAt).ThenByDescending(x => x.Id).ToListAsync(ct);
        return new(summary.Id, summary.SessionCode, summary.Status, summary.OpenedBy, summary.OpenedByName,
            summary.OpenedAt, summary.OpeningBalance, summary.CashInTotal, summary.CashOutTotal,
            summary.ApprovedAdjustmentInTotal, summary.ApprovedAdjustmentOutTotal, summary.PostCloseAdjustmentNet,
            summary.TheoreticalBalance, summary.ClosingExpected, summary.ClosingCounted, summary.VarianceAmount,
            summary.VarianceNote, summary.VarianceSubmittedAt, summary.VarianceDecision, summary.VarianceApprovedBy,
            summary.VarianceApprovedByName, summary.VarianceApprovedAt, summary.VarianceApprovalNote,
            summary.ClosedBy, summary.ClosedByName, summary.ClosedAt, summary.PendingAdjustmentCount,
            await MapAdjustmentsAsync(adjustments, ct));
    }

    public async Task<CashSessionDetailResponse> OpenAsync(OpenCashSessionRequest request, AuditLogContext context, CancellationToken ct = default)
    {
        var actor = Actor(context);
        if (request.OpeningBalance < 0) throw new BadRequestException("Tiền đầu ca không được âm.");
        await using var transaction = await SaleInvoiceHelper.BeginTransactionIfRelationalAsync(db, ct);
        if (await db.CashSessions.AnyAsync(x => x.Status != CashSessionStatus.CLOSED, ct))
            throw new ConflictException("Đã có ca két đang mở hoặc chờ duyệt chênh lệch.");
        var session = new CashSessionModel { OpenedBy = actor, OpenedAt = Now(), OpeningBalance = request.OpeningBalance };
        db.CashSessions.Add(session);
        try
        {
            await AuditAsync("CASH_SESSION_OPEN", "cash_session", session.Id, null,
                new { session.Status, session.OpeningBalance }, request.Note?.Trim() is { Length: > 0 } note ? note : "Mở ca két", context, ct);
            if (transaction is not null) await transaction.CommitAsync(ct);
        }
        catch (DbUpdateException exception) when (IsUniqueViolation(exception))
        {
            throw new ConflictException("Đã có ca két đang mở hoặc chờ duyệt chênh lệch.");
        }
        return await GetByIdAsync(session.Id, ct);
    }

    public async Task<CashSessionDetailResponse> CloseAsync(Guid id, CloseCashSessionRequest request, AuditLogContext context, CancellationToken ct = default)
    {
        var actor = Actor(context);
        if (request.ClosingCounted < 0) throw new BadRequestException("Tiền kiểm đếm không được âm.");
        var varianceNote = string.IsNullOrWhiteSpace(request.VarianceNote) ? null : request.VarianceNote.Trim();
        if (varianceNote?.Length > 500) throw new BadRequestException("Giải trình chênh lệch không được dài quá 500 ký tự.");
        ValidateDenominations(request);
        await using var transaction = await SaleInvoiceHelper.BeginTransactionIfRelationalAsync(db, ct);
        var session = await CashSessionBalanceHelper.LockAsync(db, id, ct) ?? throw MissingSession();
        RequireOpen(session);
        if (await db.CashSessionAdjustments.AnyAsync(x => x.CashSessionId == id && x.Status == CashAdjustmentStatus.PENDING_APPROVAL, ct))
            throw new ConflictException("Cần xử lý tất cả đề nghị điều chỉnh trước khi đóng ca.");
        var balance = await CashSessionBalanceHelper.CalculateAsync(db, session, ct);
        var variance = request.ClosingCounted - balance.TheoreticalBalance;
        if (variance != 0 && varianceNote is null)
            throw new BadRequestException("Cần giải trình chênh lệch trước khi đóng ca.");
        var before = new { session.Status };
        session.ClosingExpected = balance.TheoreticalBalance;
        session.ClosingCounted = request.ClosingCounted;
        session.VarianceNote = varianceNote;
        session.ClosedBy = actor;
        session.Status = variance == 0 ? CashSessionStatus.CLOSED : CashSessionStatus.PENDING_VARIANCE_APPROVAL;
        session.ClosedAt = variance == 0 ? Now() : null;
        session.VarianceSubmittedAt = variance == 0 ? null : Now();
        session.VarianceDecision = null;
        session.VarianceApprovedBy = null;
        session.VarianceApprovedAt = null;
        session.VarianceApprovalNote = null;
        await AuditAsync(variance == 0 ? "CASH_SESSION_CLOSE" : "CASH_SESSION_CLOSE_PENDING_VARIANCE", "cash_session", id,
            before, new { session.Status, session.ClosingExpected, session.ClosingCounted, session.VarianceNote, request.Denominations },
            varianceNote ?? "Đóng ca két khớp số tiền", context, ct);
        if (transaction is not null) await transaction.CommitAsync(ct);
        return await GetByIdAsync(id, ct);
    }

    public async Task<CashSessionDetailResponse> DecideVarianceAsync(Guid id, CashVarianceApprovalRequest request,
        bool isAdmin, AuditLogContext context, CancellationToken ct = default)
    {
        var actor = RequireAdmin(isAdmin, context);
        var note = RequiredNote(request.Note);
        if (request.Decision is null || !Enum.IsDefined(request.Decision.Value))
            throw new BadRequestException("Vui lòng chọn quyết định phê duyệt hợp lệ.");
        await using var transaction = await SaleInvoiceHelper.BeginTransactionIfRelationalAsync(db, ct);
        var session = await CashSessionBalanceHelper.LockAsync(db, id, ct) ?? throw MissingSession();
        if (session.Status != CashSessionStatus.PENDING_VARIANCE_APPROVAL)
            throw new ConflictException("Ca két không ở trạng thái chờ duyệt chênh lệch.");
        if (session.ClosedBy == actor) throw new ForbiddenException("Không được tự duyệt chênh lệch ca do mình đóng.");
        var before = new { session.Status, session.ClosingExpected, session.ClosingCounted, session.ClosedBy, session.VarianceNote, session.VarianceSubmittedAt };
        session.VarianceDecision = request.Decision;
        session.VarianceApprovedBy = actor;
        session.VarianceApprovedAt = Now();
        session.VarianceApprovalNote = note;
        session.Status = request.Decision == CashVarianceDecision.APPROVED ? CashSessionStatus.CLOSED : CashSessionStatus.OPEN;
        if (request.Decision == CashVarianceDecision.APPROVED) session.ClosedAt = Now();
        else
        {
            session.ClosingExpected = null;
            session.ClosingCounted = null;
            session.ClosedBy = null;
            session.ClosedAt = null;
            session.VarianceSubmittedAt = null;
        }
        await AuditAsync($"CASH_SESSION_VARIANCE_{request.Decision}", "cash_session", id, before,
            new { session.Status, session.VarianceDecision, session.VarianceApprovedBy, session.VarianceApprovedAt, session.VarianceApprovalNote }, note, context, ct);
        if (transaction is not null) await transaction.CommitAsync(ct);
        return await GetByIdAsync(id, ct);
    }

    public async Task<CashSessionAdjustmentResponse> CreateAdjustmentAsync(Guid id, CreateCashAdjustmentRequest request,
        AuditLogContext context, CancellationToken ct = default)
    {
        var actor = Actor(context);
        var reason = RequiredNote(request.Reason);
        if (request.Amount <= 0 || !Enum.IsDefined(request.Direction)) throw new BadRequestException("Số tiền điều chỉnh phải lớn hơn 0 và chiều thu chi phải hợp lệ.");
        var key = request.IdempotencyKey?.Trim();
        if (key?.Length > 80) throw new BadRequestException("Khóa chống trùng không được dài quá 80 ký tự.");
        key = string.IsNullOrEmpty(key) ? null : key;
        await using var transaction = await SaleInvoiceHelper.BeginTransactionIfRelationalAsync(db, ct);
        var session = await CashSessionBalanceHelper.LockAsync(db, id, ct) ?? throw MissingSession();
        if (key is not null)
        {
            var existing = await db.CashSessionAdjustments.AsNoTracking().SingleOrDefaultAsync(x => x.IdempotencyKey == key, ct);
            if (existing is not null)
            {
                EnsureSameAdjustment(existing, id, request, actor, reason);
                return (await MapAdjustmentsAsync([existing], ct)).Single();
            }
        }
        if (session.Status == CashSessionStatus.PENDING_VARIANCE_APPROVAL)
            throw new ConflictException("Không thể điều chỉnh két khi ca đang chờ duyệt chênh lệch.");
        if (session.Status == CashSessionStatus.OPEN && request.Direction == CashAdjustmentDirection.OUT)
            CashSessionBalanceHelper.EnsureSufficientBalance((await CashSessionBalanceHelper.CalculateAsync(db, session, ct)).TheoreticalBalance, request.Amount);
        var adjustment = new CashSessionAdjustmentModel
        {
            CashSessionId = id, Direction = request.Direction, Amount = request.Amount, Reason = reason,
            IdempotencyKey = key, IsPostClose = session.Status == CashSessionStatus.CLOSED,
            RequestedBy = actor, RequestedAt = Now(), AdjustmentNo = await NextAdjustmentNoAsync(ct)
        };
        db.CashSessionAdjustments.Add(adjustment);
        try
        {
            await AuditAsync("CASH_ADJUSTMENT_PROPOSED", "cash_session_adjustment", adjustment.Id, null,
                new { adjustment.CashSessionId, adjustment.AdjustmentNo, adjustment.Direction, adjustment.Amount, adjustment.Status, adjustment.IsPostClose }, reason, context, ct);
            if (transaction is not null) await transaction.CommitAsync(ct);
        }
        catch (DbUpdateException exception) when (key is not null && IsUniqueViolation(exception))
        {
            if (transaction is not null) await transaction.RollbackAsync(ct);
            db.ChangeTracker.Clear();
            var existing = await db.CashSessionAdjustments.AsNoTracking().SingleOrDefaultAsync(x => x.IdempotencyKey == key, ct);
            if (existing is null) throw;
            EnsureSameAdjustment(existing, id, request, actor, reason);
            return (await MapAdjustmentsAsync([existing], ct)).Single();
        }
        return (await MapAdjustmentsAsync([adjustment], ct)).Single();
    }

    public async Task<CashSessionAdjustmentResponse> DecideAdjustmentAsync(Guid id, Guid adjustmentId,
        CashAdjustmentDecisionRequest request, bool isAdmin, AuditLogContext context, CancellationToken ct = default)
    {
        var actor = RequireAdmin(isAdmin, context);
        var note = RequiredNote(request.Note);
        if (request.Decision is not (CashAdjustmentStatus.APPROVED or CashAdjustmentStatus.REJECTED))
            throw new BadRequestException("Quyết định chỉ nhận APPROVED hoặc REJECTED.");
        await using var transaction = await SaleInvoiceHelper.BeginTransactionIfRelationalAsync(db, ct);
        var session = await CashSessionBalanceHelper.LockAsync(db, id, ct) ?? throw MissingSession();
        var adjustment = await db.CashSessionAdjustments.SingleOrDefaultAsync(x => x.Id == adjustmentId && x.CashSessionId == id, ct)
            ?? throw new NotFoundException("Không tìm thấy đề nghị điều chỉnh két.");
        if (adjustment.Status != CashAdjustmentStatus.PENDING_APPROVAL) throw new ConflictException("Đề nghị điều chỉnh đã được xử lý.");
        if (adjustment.RequestedBy == actor) throw new ForbiddenException("Không được tự duyệt đề nghị điều chỉnh của mình.");
        if (!adjustment.IsPostClose && session.Status != CashSessionStatus.OPEN) throw new ConflictException("Ca két phải đang mở để xử lý điều chỉnh trong ca.");
        if (!adjustment.IsPostClose && request.Decision == CashAdjustmentStatus.APPROVED && adjustment.Direction == CashAdjustmentDirection.OUT)
            CashSessionBalanceHelper.EnsureSufficientBalance((await CashSessionBalanceHelper.CalculateAsync(db, session, ct)).TheoreticalBalance, adjustment.Amount);
        var before = new { adjustment.Status };
        adjustment.Status = request.Decision.Value;
        adjustment.ReviewedBy = actor;
        adjustment.ReviewedAt = Now();
        adjustment.ReviewNote = note;
        await AuditAsync($"CASH_ADJUSTMENT_{request.Decision}", "cash_session_adjustment", adjustmentId, before,
            new { adjustment.Status, adjustment.ReviewedBy, adjustment.ReviewedAt, adjustment.ReviewNote }, note, context, ct);
        if (transaction is not null) await transaction.CommitAsync(ct);
        return (await MapAdjustmentsAsync([adjustment], ct)).Single();
    }

    public async Task<CashAdjustmentListResponse> ListAdjustmentsAsync(CashAdjustmentStatus? status = null,
        Guid? cashSessionId = null, int page = 1, int pageSize = 20, CancellationToken ct = default)
    {
        (page, pageSize) = NormalizePage(page, pageSize);
        var query = db.CashSessionAdjustments.AsNoTracking().AsQueryable();
        if (status.HasValue) query = query.Where(x => x.Status == status);
        if (cashSessionId.HasValue) query = query.Where(x => x.CashSessionId == cashSessionId);
        var total = await query.CountAsync(ct);
        var rows = await query.OrderByDescending(x => x.RequestedAt).ThenByDescending(x => x.Id)
            .Skip((page - 1) * pageSize).Take(pageSize).ToListAsync(ct);
        return new(page, pageSize, total, await MapAdjustmentsAsync(rows, ct));
    }

    public async Task<CashSessionEntriesResponse> GetEntriesAsync(Guid id, string? direction = null,
        string? entryType = null, int page = 1, int pageSize = 20, CancellationToken ct = default)
    {
        (page, pageSize) = NormalizePage(page, pageSize);
        direction = direction?.Trim().ToUpperInvariant();
        entryType = entryType?.Trim().ToUpperInvariant();
        if (direction is not (null or "" or "IN" or "OUT") || entryType is not (null or "" or "PAYMENT" or "ADJUSTMENT"))
            throw new BadRequestException("Bộ lọc sổ quỹ không hợp lệ.");
        var session = await db.CashSessions.AsNoTracking().SingleOrDefaultAsync(x => x.Id == id, ct) ?? throw MissingSession();
        var balance = await CashSessionBalanceHelper.CalculateAsync(db, session, ct);
        var offset = (page - 1) * pageSize;
        var (total, entries) = db.Database.IsRelational()
            ? await ReadPostgresLedgerPageAsync(id, direction ?? "", entryType ?? "", offset, pageSize, ct)
            : await ReadInMemoryLedgerPageAsync(id, direction, entryType, offset, pageSize, ct);
        return new(id, CashSessionBalanceHelper.GetSessionCode(id), session.Status, session.OpeningBalance,
            balance.CashInTotal, balance.CashOutTotal, balance.ApprovedAdjustmentInTotal - balance.ApprovedAdjustmentOutTotal,
            balance.PostCloseAdjustmentNet, balance.TheoreticalBalance, page, pageSize, total, entries);
    }

    private async Task<(int Total, IReadOnlyList<CashSessionEntryResponse> Entries)> ReadPostgresLedgerPageAsync(
        Guid id, string direction, string entryType, int offset, int pageSize, CancellationToken ct)
    {
        var ledger = db.Database.SqlQuery<CashSessionEntryResponse>($"""
            SELECT p."Id", 'PAYMENT'::text AS "EntryType", p."PaymentNo" AS "ReferenceNo",
                   p."PaymentType" AS "Category", p."Direction", p."Amount", p."Status",
                   true AS "AffectsBalance", false AS "IsPostClose", NULL::text AS "Note",
                   p."CreatedBy" AS "ActorId", e."FullName" AS "ActorName",
                   COALESCE(p."PaidAt", p."CreatedAt") AS "OccurredAt"
            FROM payments AS p
            JOIN employee AS e ON e."Id" = p."CreatedBy"
            WHERE p."CashSessionId" = {id} AND p."Method" = 'CASH' AND p."Status" = 'SUCCEEDED'
              AND {entryType} IN ('', 'PAYMENT') AND ({direction} = '' OR p."Direction" = {direction})
            UNION ALL
            SELECT a."Id", 'ADJUSTMENT'::text, a."AdjustmentNo", 'CASH_ADJUSTMENT'::text,
                   a."Direction", a."Amount", a."Status", a."Status" = 'APPROVED' AND NOT a."IsPostClose",
                   a."IsPostClose", a."Reason", a."RequestedBy", e."FullName", a."RequestedAt"
            FROM cash_session_adjustments AS a
            JOIN employee AS e ON e."Id" = a."RequestedBy"
            WHERE a."CashSessionId" = {id}
              AND {entryType} IN ('', 'ADJUSTMENT') AND ({direction} = '' OR a."Direction" = {direction})
            """);
        var total = await ledger.CountAsync(ct);
        var entries = await ledger.OrderByDescending(entry => entry.OccurredAt).ThenByDescending(entry => entry.Id)
            .Skip(offset).Take(pageSize).ToListAsync(ct);
        return (total, entries);
    }

    private async Task<(int Total, IReadOnlyList<CashSessionEntryResponse> Entries)> ReadInMemoryLedgerPageAsync(
        Guid id, string? direction, string? entryType, int offset, int pageSize, CancellationToken ct)
    {
        var paymentQuery = db.Payments.AsNoTracking()
            .Where(payment => payment.CashSessionId == id && payment.Method == PaymentMethod.CASH && payment.Status == PaymentStatus.SUCCEEDED);
        if (direction is "IN" or "OUT")
            paymentQuery = paymentQuery.Where(payment => payment.Direction == Enum.Parse<PaymentDirection>(direction));
        var paymentRows = string.Equals(entryType, "ADJUSTMENT", StringComparison.Ordinal)
            ? []
            : await (from payment in paymentQuery
                    join employee in db.Employees.AsNoTracking() on payment.CreatedBy equals employee.Id
                    select new
                    {
                        payment.Id,
                        payment.PaymentNo,
                        payment.PaymentType,
                        payment.Direction,
                        payment.Amount,
                        payment.Status,
                        payment.CreatedBy,
                        ActorName = employee.FullName,
                        OccurredAt = payment.PaidAt ?? payment.CreatedAt,
                    }).ToListAsync(ct);
        var adjustmentQuery = db.CashSessionAdjustments.AsNoTracking().Where(adjustment => adjustment.CashSessionId == id);
        if (direction is "IN" or "OUT")
            adjustmentQuery = adjustmentQuery.Where(adjustment => adjustment.Direction == Enum.Parse<CashAdjustmentDirection>(direction));
        var adjustmentRows = string.Equals(entryType, "PAYMENT", StringComparison.Ordinal)
            ? []
            : await (from adjustment in adjustmentQuery
                    join employee in db.Employees.AsNoTracking() on adjustment.RequestedBy equals employee.Id
                    select new
                    {
                        adjustment.Id,
                        adjustment.AdjustmentNo,
                        adjustment.Direction,
                        adjustment.Amount,
                        adjustment.Status,
                        adjustment.IsPostClose,
                        adjustment.Reason,
                        adjustment.RequestedBy,
                        ActorName = employee.FullName,
                        OccurredAt = adjustment.RequestedAt,
                    }).ToListAsync(ct);
        var allEntries = paymentRows.Select(payment => new CashSessionEntryResponse(
                payment.Id, "PAYMENT", payment.PaymentNo, payment.PaymentType.ToString(), payment.Direction.ToString(),
                payment.Amount, payment.Status.ToString(), true, false, null, payment.CreatedBy, payment.ActorName, payment.OccurredAt))
            .Concat(adjustmentRows.Select(adjustment => new CashSessionEntryResponse(
                adjustment.Id, "ADJUSTMENT", adjustment.AdjustmentNo, "CASH_ADJUSTMENT", adjustment.Direction.ToString(),
                adjustment.Amount, adjustment.Status.ToString(), adjustment.Status == CashAdjustmentStatus.APPROVED && !adjustment.IsPostClose,
                adjustment.IsPostClose, adjustment.Reason, adjustment.RequestedBy, adjustment.ActorName, adjustment.OccurredAt)))
            .ToList();
        var total = allEntries.Count;
        var entries = allEntries.OrderByDescending(x => x.OccurredAt).ThenByDescending(x => x.Id)
            .Skip(offset).Take(pageSize).ToArray();
        return (total, entries);
    }

    private async Task<IReadOnlyList<CashSessionSummaryResponse>> MapSummariesAsync(IReadOnlyList<CashSessionModel> sessions, CancellationToken ct)
    {
        if (sessions.Count == 0) return [];
        var ids = sessions.Select(x => x.Id).ToArray();
        var payments = await db.Payments.AsNoTracking()
            .Where(x => x.CashSessionId.HasValue && ids.Contains(x.CashSessionId.Value) && x.Method == PaymentMethod.CASH && x.Status == PaymentStatus.SUCCEEDED)
            .GroupBy(x => new { x.CashSessionId, x.Direction }).Select(x => new { x.Key.CashSessionId, x.Key.Direction, Amount = x.Sum(p => p.Amount) }).ToListAsync(ct);
        var adjustments = await db.CashSessionAdjustments.AsNoTracking().Where(x => ids.Contains(x.CashSessionId))
            .GroupBy(x => new { x.CashSessionId, x.Status, x.Direction, x.IsPostClose })
            .Select(x => new { x.Key.CashSessionId, x.Key.Status, x.Key.Direction, x.Key.IsPostClose, Amount = x.Sum(a => a.Amount), Count = x.Count() }).ToListAsync(ct);
        var actorIds = sessions.SelectMany(x => new Guid?[] { x.OpenedBy, x.ClosedBy, x.VarianceApprovedBy }).Where(x => x.HasValue).Select(x => x!.Value).Distinct().ToArray();
        var names = await db.Employees.AsNoTracking().Where(x => actorIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => x.FullName, ct);
        return sessions.Select(session =>
        {
            var cashIn = payments.Where(x => x.CashSessionId == session.Id && x.Direction == PaymentDirection.IN).Sum(x => x.Amount);
            var cashOut = payments.Where(x => x.CashSessionId == session.Id && x.Direction == PaymentDirection.OUT).Sum(x => x.Amount);
            var approved = adjustments.Where(x => x.CashSessionId == session.Id && x.Status == CashAdjustmentStatus.APPROVED).ToArray();
            var adjustmentIn = approved.Where(x => !x.IsPostClose && x.Direction == CashAdjustmentDirection.IN).Sum(x => x.Amount);
            var adjustmentOut = approved.Where(x => !x.IsPostClose && x.Direction == CashAdjustmentDirection.OUT).Sum(x => x.Amount);
            var postClose = approved.Where(x => x.IsPostClose).Sum(x => x.Direction == CashAdjustmentDirection.IN ? x.Amount : -x.Amount);
            return new CashSessionSummaryResponse(session.Id, CashSessionBalanceHelper.GetSessionCode(session.Id), session.Status,
                session.OpenedBy, names.GetValueOrDefault(session.OpenedBy, "Nhân viên"), session.OpenedAt, session.OpeningBalance,
                cashIn, cashOut, adjustmentIn, adjustmentOut, postClose, session.OpeningBalance + cashIn - cashOut + adjustmentIn - adjustmentOut,
                session.ClosingExpected, session.ClosingCounted, session.ClosingCounted - session.ClosingExpected, session.VarianceNote,
                session.VarianceSubmittedAt, session.VarianceDecision, session.VarianceApprovedBy,
                session.VarianceApprovedBy.HasValue ? names.GetValueOrDefault(session.VarianceApprovedBy.Value) : null,
                session.VarianceApprovedAt, session.VarianceApprovalNote, session.ClosedBy,
                session.ClosedBy.HasValue ? names.GetValueOrDefault(session.ClosedBy.Value) : null, session.ClosedAt,
                adjustments.Where(x => x.CashSessionId == session.Id && x.Status == CashAdjustmentStatus.PENDING_APPROVAL).Sum(x => x.Count));
        }).ToArray();
    }

    private async Task<IReadOnlyList<CashSessionAdjustmentResponse>> MapAdjustmentsAsync(IReadOnlyList<CashSessionAdjustmentModel> rows, CancellationToken ct)
    {
        if (rows.Count == 0) return [];
        var actorIds = rows.SelectMany(x => new Guid?[] { x.RequestedBy, x.ReviewedBy }).Where(x => x.HasValue).Select(x => x!.Value).Distinct().ToArray();
        var names = await db.Employees.AsNoTracking().Where(x => actorIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => x.FullName, ct);
        return rows.Select(x => new CashSessionAdjustmentResponse(x.Id, x.CashSessionId, CashSessionBalanceHelper.GetSessionCode(x.CashSessionId),
            x.AdjustmentNo, x.Direction, x.Amount, x.Reason, x.Status, x.IsPostClose, x.RequestedBy,
            names.GetValueOrDefault(x.RequestedBy, "Nhân viên"), x.RequestedAt, x.ReviewedBy,
            x.ReviewedBy.HasValue ? names.GetValueOrDefault(x.ReviewedBy.Value) : null, x.ReviewedAt, x.ReviewNote)).ToArray();
    }

    private async Task<string> NextAdjustmentNoAsync(CancellationToken ct)
    {
        if (!db.Database.IsRelational()) return $"CA-{Guid.NewGuid():N}"[..23].ToUpperInvariant();
        var sequence = await db.Database.SqlQuery<long>($"SELECT nextval('seq_cash_adjustment_no') AS \"Value\"").SingleAsync(ct);
        return $"CA-{sequence:D8}";
    }

    private Task AuditAsync(string action, string entityType, Guid id, object? before, object after,
        string reason, AuditLogContext context, CancellationToken ct) =>
        audit.CreateAuditLogEntryAsync(new(action, entityType, id, before, after, reason, context), ct);

    private DateTime Now() => clock.GetUtcNow().UtcDateTime;
    private static Guid Actor(AuditLogContext context) => context.ActorId is { } id && id != Guid.Empty ? id : throw new UnauthorizedException("Chưa xác thực nhân viên.");
    private static Guid RequireAdmin(bool isAdmin, AuditLogContext context)
    {
        var actor = Actor(context);
        if (!isAdmin) throw new ForbiddenException("Chỉ Admin được phê duyệt.");
        return actor;
    }
    private static string RequiredNote(string? note) => string.IsNullOrWhiteSpace(note) || note.Trim().Length > 500
        ? throw new BadRequestException("Lý do bắt buộc và không quá 500 ký tự.") : note.Trim();
    private static void RequireOpen(CashSessionModel session)
    {
        if (session.Status != CashSessionStatus.OPEN) throw new ConflictException("Ca két không ở trạng thái đang mở.");
    }
    private static NotFoundException MissingSession() => new("Không tìm thấy ca két.");
    private static (int Page, int PageSize) NormalizePage(int page, int pageSize) => (Math.Clamp(page, 1, 1000000), Math.Clamp(pageSize, 1, 100));
    private static bool IsUniqueViolation(DbUpdateException exception) => exception.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation };
    private static void EnsureSameAdjustment(CashSessionAdjustmentModel existing, Guid id, CreateCashAdjustmentRequest request, Guid actor, string reason)
    {
        if (existing.CashSessionId != id || existing.Direction != request.Direction || existing.Amount != request.Amount || existing.RequestedBy != actor || existing.Reason != reason)
            throw new ConflictException("Khóa chống trùng đã được dùng cho một đề nghị khác.");
    }
    private static void ValidateDenominations(CloseCashSessionRequest request)
    {
        if (request.Denominations is null) return;
        if (request.Denominations.Select(x => x.Denomination).Distinct().Count() != request.Denominations.Count ||
            request.Denominations.Any(x => !Denominations.Contains(x.Denomination) || x.NoteCount < 0))
            throw new BadRequestException("Bảng kiểm đếm mệnh giá không hợp lệ.");
        try
        {
            if (request.Denominations.Aggregate(0L, (total, row) => checked(total + row.Denomination * row.NoteCount)) != request.ClosingCounted)
                throw new BadRequestException("Tổng kiểm đếm mệnh giá không khớp tiền kiểm đếm.");
        }
        catch (OverflowException) { throw new BadRequestException("Số tiền kiểm đếm không hợp lệ."); }
    }
}
