using System.ComponentModel.DataAnnotations;
using System.Text.Json.Serialization;
using backend.src.Models.Enums;

namespace backend.src.Dto.CashSessionDto;

public sealed record CashDenominationCountDto(long Denomination, int NoteCount);

public sealed record OpenCashSessionRequest(long OpeningBalance, string? Note = null);

public sealed record CloseCashSessionRequest(
    long ClosingCounted,
    string? VarianceNote = null,
    IReadOnlyList<CashDenominationCountDto>? Denominations = null);

public sealed record CreateCashAdjustmentRequest(
    CashAdjustmentDirection Direction,
    long Amount,
    string Reason,
    string? IdempotencyKey = null);

public sealed record CashVarianceApprovalRequest([Required][property: JsonRequired] CashVarianceDecision? Decision, string Note);

public sealed record CashAdjustmentDecisionRequest([Required][property: JsonRequired] CashAdjustmentStatus? Decision, string Note);

public sealed record CashSessionAdjustmentResponse(
    Guid Id, Guid CashSessionId, string SessionCode, string AdjustmentNo,
    CashAdjustmentDirection Direction, long Amount, string Reason,
    CashAdjustmentStatus Status, bool IsPostClose, Guid RequestedBy,
    string RequestedByName, DateTime RequestedAt, Guid? ReviewedBy,
    string? ReviewedByName, DateTime? ReviewedAt, string? ReviewNote);

public sealed record CashSessionSummaryResponse(
    Guid Id, string SessionCode, CashSessionStatus Status, Guid OpenedBy,
    string OpenedByName, DateTime OpenedAt, long OpeningBalance, long CashInTotal,
    long CashOutTotal, long ApprovedAdjustmentInTotal, long ApprovedAdjustmentOutTotal,
    long PostCloseAdjustmentNet, long TheoreticalBalance, long? ClosingExpected,
    long? ClosingCounted, long? VarianceAmount, string? VarianceNote,
    DateTime? VarianceSubmittedAt, CashVarianceDecision? VarianceDecision,
    Guid? VarianceApprovedBy, string? VarianceApprovedByName, DateTime? VarianceApprovedAt,
    string? VarianceApprovalNote, Guid? ClosedBy, string? ClosedByName,
    DateTime? ClosedAt, int PendingAdjustmentCount);

public sealed record CashSessionDetailResponse(
    Guid Id, string SessionCode, CashSessionStatus Status, Guid OpenedBy,
    string OpenedByName, DateTime OpenedAt, long OpeningBalance, long CashInTotal,
    long CashOutTotal, long ApprovedAdjustmentInTotal, long ApprovedAdjustmentOutTotal,
    long PostCloseAdjustmentNet, long TheoreticalBalance, long? ClosingExpected,
    long? ClosingCounted, long? VarianceAmount, string? VarianceNote,
    DateTime? VarianceSubmittedAt, CashVarianceDecision? VarianceDecision,
    Guid? VarianceApprovedBy, string? VarianceApprovedByName, DateTime? VarianceApprovedAt,
    string? VarianceApprovalNote, Guid? ClosedBy, string? ClosedByName,
    DateTime? ClosedAt, int PendingAdjustmentCount,
    IReadOnlyList<CashSessionAdjustmentResponse> Adjustments);

public sealed record CurrentCashSessionResponse(
    bool HasActiveSession, CashSessionDetailResponse? Session,
    CashSessionSummaryResponse? LastClosedSession);

public sealed record CashSessionEntryResponse(
    Guid Id, string EntryType, string ReferenceNo, string Category, string Direction,
    long Amount, string Status, bool AffectsBalance, bool IsPostClose, string? Note,
    Guid ActorId, string ActorName, DateTime OccurredAt);

public sealed record CashSessionEntriesResponse(
    Guid CashSessionId, string SessionCode, CashSessionStatus SessionStatus,
    long OpeningBalance, long CashInTotal, long CashOutTotal, long ApprovedAdjustmentNet,
    long PostCloseAdjustmentNet, long TheoreticalBalance, int Page, int PageSize,
    int TotalItems, IReadOnlyList<CashSessionEntryResponse> Items);

public sealed record CashSessionListResponse(
    int Page, int PageSize, int TotalItems, IReadOnlyList<CashSessionSummaryResponse> Items);

public sealed record CashAdjustmentListResponse(
    int Page, int PageSize, int TotalItems, IReadOnlyList<CashSessionAdjustmentResponse> Items);
