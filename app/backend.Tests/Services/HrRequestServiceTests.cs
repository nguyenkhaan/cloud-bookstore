using backend.src.Data;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.HrRequestDto;
using backend.src.Dto.UploadDto;
using backend.src.Exceptions;
using backend.src.Infrastructure;
using backend.src.Models;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Xunit;

namespace backend.Tests.Services;

public sealed class HrRequestServiceTests
{
    private static readonly DateOnly ApplyDate = new(2026, 11, 20);

    [Fact]
    public async Task ListAsync_scopes_mine_to_actor_and_pending_queue_to_admin ()
    {
        await using var db = CreateDbContext();
        var roles = SeedRoles(db);
        var requester = NewEmployee(roles[RoleName.CASHIER], "Requester", "requester@comicpos.vn", "NV-0001");
        var other = NewEmployee(roles[RoleName.CASHIER], "Other", "other@comicpos.vn", "NV-0002");
        var admin = NewEmployee(roles[RoleName.ADMIN], "Admin", "admin@comicpos.vn", "NV-0003");
        db.Employees.AddRange(requester, other, admin);
        db.HrRequests.AddRange(
            NewRequest(requester.Id, HrRequestStatus.PENDING),
            NewRequest(other.Id, HrRequestStatus.PENDING),
            NewRequest(other.Id, HrRequestStatus.APPROVED));
        await db.SaveChangesAsync();
        var service = CreateService(db);

        var mine = await service.ListAsync(requester.Id, new HrRequestQuery("mine"), isAdmin: false);
        Assert.Single(mine.MyRequests);
        Assert.Empty(mine.ApprovalQueue);
        Assert.Equal(1, mine.MyCount);
        Assert.Equal(2, mine.PendingApprovalCount);

        var adminView = await service.ListAsync(admin.Id, new HrRequestQuery("pending"), isAdmin: true);
        Assert.Empty(adminView.MyRequests);
        Assert.Equal(2, adminView.ApprovalQueue.Count);
        Assert.All(adminView.ApprovalQueue, item => Assert.Equal("pending", item.Status.ToString().ToLowerInvariant()));
    }

    [Fact]
    public async Task GetOptionsAsync_lists_active_peers_and_actor_work_records ()
    {
        await using var db = CreateDbContext();
        var roles = SeedRoles(db);
        var actor = NewEmployee(roles[RoleName.CASHIER], "Actor", "actor@comicpos.vn", "NV-0001");
        var peer = NewEmployee(roles[RoleName.CASHIER], "Peer", "peer@comicpos.vn", "NV-0002");
        var inactive = NewEmployee(roles[RoleName.CASHIER], "Inactive", "inactive@comicpos.vn", "NV-0003",
            status: EmployeeStatus.LOCKED);
        db.Employees.AddRange(actor, peer, inactive);
        db.EmployeeWorkRecords.Add(new EmployeeWorkRecordModel
        {
            EmployeeId = actor.Id,
            WorkDate = ApplyDate,
            ShiftNo = 2,
            AttendanceStatus = AttendanceStatus.INCOMPLETE
        });
        await db.SaveChangesAsync();
        var service = CreateService(db);

        var options = await service.GetOptionsAsync(actor.Id);

        Assert.Single(options.Employees);
        Assert.Equal(peer.Id.ToString(), options.Employees[0].Value);
        Assert.Contains("NV-0002", options.Employees[0].Label);
        Assert.Single(options.WorkRecords);
        Assert.Equal("20/11/2026 · Ca 2", options.WorkRecords[0].Label);
        Assert.Equal(ApplyDate, options.WorkRecords[0].ApplyDate);
        Assert.Equal(2, (int)(options.WorkRecords[0].ShiftNo ?? 0));
    }

    [Fact]
    public async Task CreateAsync_derives_requester_from_actor_and_writes_audit ()
    {
        await using var db = CreateDbContext();
        var roles = SeedRoles(db);
        var requester = NewEmployee(roles[RoleName.CASHIER], "Requester", "requester@comicpos.vn", "NV-0001");
        var replacement = NewEmployee(roles[RoleName.CASHIER], "Replacement", "replacement@comicpos.vn", "NV-0002");
        db.Employees.AddRange(requester, replacement);
        await db.SaveChangesAsync();
        var service = CreateService(db);

        var created = await service.CreateAsync(requester.Id, new CreateHrRequestRequest(
            HrRequestType.LEAVE, ApplyDate, 1, null, replacement.Id, null, null, "Xin nghỉ phép gia đình."),
            new AuditLogContext(requester.Id, null));

        Assert.Equal(requester.Id, created.RequesterId);
        Assert.Equal(HrRequestStatus.PENDING, created.Status);
        Assert.Equal("Replacement", created.ReplacementName);
        Assert.StartsWith("HR-", created.RequestCode);

        var persisted = await db.HrRequests.SingleAsync();
        Assert.Equal(requester.Id, persisted.RequesterId);
        Assert.Contains(await db.HrRequestHistories.ToListAsync(), history => history.Action == "SUBMITTED");
        var audit = await db.AuditLogs.SingleAsync();
        Assert.Equal("CREATE_HR_REQUEST", audit.Action);
        Assert.Equal("hr_request", audit.EntityType);
        Assert.Contains("\"Type\":\"LEAVE\"", audit.AfterData);
    }

    [Fact]
    public async Task CreateAsync_validates_shift_swap_and_reason ()
    {
        await using var db = CreateDbContext();
        var roles = SeedRoles(db);
        var requester = NewEmployee(roles[RoleName.CASHIER], "Requester", "requester@comicpos.vn", "NV-0001");
        db.Employees.Add(requester);
        await db.SaveChangesAsync();
        var service = CreateService(db);

        await Assert.ThrowsAsync<BadRequestException>(() => service.CreateAsync(requester.Id,
            new CreateHrRequestRequest(HrRequestType.SHIFT_SWAP, ApplyDate, 1, null, null, null, null, "Đổi ca"),
            new AuditLogContext(requester.Id, null)));

        await Assert.ThrowsAsync<BadRequestException>(() => service.CreateAsync(requester.Id,
            new CreateHrRequestRequest(HrRequestType.LEAVE, ApplyDate, 1, null, null, null, null, "   "),
            new AuditLogContext(requester.Id, null)));
    }

    [Fact]
    public async Task CancelAsync_only_allows_the_requester_to_cancel_a_pending_request ()
    {
        await using var db = CreateDbContext();
        var roles = SeedRoles(db);
        var requester = NewEmployee(roles[RoleName.CASHIER], "Requester", "requester@comicpos.vn", "NV-0001");
        var other = NewEmployee(roles[RoleName.CASHIER], "Other", "other@comicpos.vn", "NV-0002");
        db.Employees.AddRange(requester, other);
        var pending = NewRequest(requester.Id, HrRequestStatus.PENDING);
        var approved = NewRequest(requester.Id, HrRequestStatus.APPROVED);
        db.HrRequests.AddRange(pending, approved);
        await db.SaveChangesAsync();
        var service = CreateService(db);

        await Assert.ThrowsAsync<ForbiddenException>(() => service.CancelAsync(other.Id, pending.Id,
            new AuditLogContext(other.Id, null)));

        await Assert.ThrowsAsync<ConflictException>(() => service.CancelAsync(requester.Id, approved.Id,
            new AuditLogContext(requester.Id, null)));

        var cancelled = await service.CancelAsync(requester.Id, pending.Id, new AuditLogContext(requester.Id, null));
        Assert.Equal(HrRequestStatus.CANCELLED, cancelled.Status);

        var cancelAudit = await db.AuditLogs.SingleAsync(log => log.Action == "CANCEL_HR_REQUEST");
        Assert.Equal("\"PENDING\"", cancelAudit.BeforeData);
        Assert.Equal("\"CANCELLED\"", cancelAudit.AfterData);
    }

    [Fact]
    public async Task ReviewAsync_enforces_maker_checker_and_pending_state ()
    {
        await using var db = CreateDbContext();
        var roles = SeedRoles(db);
        var requester = NewEmployee(roles[RoleName.CASHIER], "Requester", "requester@comicpos.vn", "NV-0001");
        var admin = NewEmployee(roles[RoleName.ADMIN], "Admin", "admin@comicpos.vn", "NV-0002");
        db.Employees.AddRange(requester, admin);
        var pending = NewRequest(requester.Id, HrRequestStatus.PENDING);
        var approved = NewRequest(requester.Id, HrRequestStatus.APPROVED);
        db.HrRequests.AddRange(pending, approved);
        await db.SaveChangesAsync();
        var service = CreateService(db);

        await Assert.ThrowsAsync<BadRequestException>(() => service.ReviewAsync(admin.Id, pending.Id,
            new HrRequestReviewRequest(HrRequestStatus.APPROVED, "  "), new AuditLogContext(admin.Id, null)));

        await Assert.ThrowsAsync<ForbiddenException>(() => service.ReviewAsync(requester.Id, pending.Id,
            new HrRequestReviewRequest(HrRequestStatus.APPROVED, "Self approve"), new AuditLogContext(requester.Id, null)));

        await Assert.ThrowsAsync<ConflictException>(() => service.ReviewAsync(admin.Id, approved.Id,
            new HrRequestReviewRequest(HrRequestStatus.APPROVED, "Already done"), new AuditLogContext(admin.Id, null)));
    }

    [Fact]
    public async Task ReviewAsync_approving_attendance_explanation_updates_work_record_atomically_with_audit ()
    {
        await using var db = CreateDbContext();
        var roles = SeedRoles(db);
        var requester = NewEmployee(roles[RoleName.CASHIER], "Requester", "requester@comicpos.vn", "NV-0001");
        var admin = NewEmployee(roles[RoleName.ADMIN], "Admin", "admin@comicpos.vn", "NV-0002");
        db.Employees.AddRange(requester, admin);
        var workRecord = new EmployeeWorkRecordModel
        {
            EmployeeId = requester.Id,
            WorkDate = ApplyDate,
            ShiftNo = 1,
            CheckInAt = null,
            CheckOutAt = null,
            AttendanceStatus = AttendanceStatus.INCOMPLETE,
            WorkedMinutes = 0,
            OvertimeMinutes = 0,
            ShiftSalary = 250_000
        };
        db.EmployeeWorkRecords.Add(workRecord);
        var request = new HrRequestModel
        {
            Id = Guid.NewGuid(),
            RequestCode = "HR-20261120-ATT001",
            Type = HrRequestType.ATTENDANCE_EXPLANATION,
            RequesterId = requester.Id,
            ApplyDate = ApplyDate,
            ShiftNo = 1,
            CorrectCheckInAt = ApplyDate.ToDateTime(new TimeOnly(8, 0)),
            CorrectCheckOutAt = ApplyDate.ToDateTime(new TimeOnly(14, 0)),
            Reason = "Máy chấm công mất mạng.",
            Status = HrRequestStatus.PENDING
        };
        db.HrRequests.Add(request);
        await db.SaveChangesAsync();
        var service = CreateService(db);

        var reviewed = await service.ReviewAsync(admin.Id, request.Id,
            new HrRequestReviewRequest(HrRequestStatus.APPROVED, "Đã đối chiếu camera quầy."),
            new AuditLogContext(admin.Id, null));

        Assert.Equal(HrRequestStatus.APPROVED, reviewed.Status);
        Assert.Equal("Admin", reviewed.ReviewedBy);
        Assert.Equal("Đã đối chiếu camera quầy.", reviewed.ReviewNote);
        Assert.Contains(reviewed.History, entry => entry.Action == "APPROVED" && entry.Note == "Đã đối chiếu camera quầy.");

        var updatedRecord = await db.EmployeeWorkRecords.SingleAsync();
        Assert.Equal(ApplyDate.ToDateTime(new TimeOnly(1, 0), DateTimeKind.Utc), updatedRecord.CheckInAt);
        Assert.Equal(ApplyDate.ToDateTime(new TimeOnly(7, 0), DateTimeKind.Utc), updatedRecord.CheckOutAt);
        Assert.Equal(360, updatedRecord.WorkedMinutes);
        Assert.Equal(60, updatedRecord.OvertimeMinutes);
        Assert.Equal(AttendanceStatus.PRESENT, updatedRecord.AttendanceStatus);
        Assert.Equal(admin.Id, updatedRecord.ApprovedBy);
        Assert.NotNull(updatedRecord.ApprovedAt);
        Assert.Equal("Đã đối chiếu camera quầy.", updatedRecord.AdjustmentReason);

        var audits = await db.AuditLogs.ToListAsync();
        var attendanceAudit = Assert.Single(audits, audit => audit.Action == "APPROVE_ATTENDANCE_ADJUSTMENT");
        Assert.Contains("\"AttendanceStatus\":\"PRESENT\"", attendanceAudit.AfterData);
        var reviewAudit = Assert.Single(audits, audit => audit.Action == "REVIEW_HR_REQUEST" && audit.EntityType == "hr_request");
        Assert.Equal("\"PENDING\"", reviewAudit.BeforeData);
        Assert.Equal("\"APPROVED\"", reviewAudit.AfterData);
    }

    [Fact]
    public async Task Attendance_explanation_times_with_unspecified_kind_persist_as_utc_on_request_and_work_record ()
    {
        await using var db = CreateDbContext();
        var roles = SeedRoles(db);
        var requester = NewEmployee(roles[RoleName.CASHIER], "Requester", "requester@comicpos.vn", "NV-0001");
        var admin = NewEmployee(roles[RoleName.ADMIN], "Admin", "admin@comicpos.vn", "NV-0002");
        db.Employees.AddRange(requester, admin);
        db.EmployeeWorkRecords.Add(new EmployeeWorkRecordModel
        {
            EmployeeId = requester.Id,
            WorkDate = ApplyDate,
            ShiftNo = 1,
            AttendanceStatus = AttendanceStatus.INCOMPLETE,
            ShiftSalary = 250_000
        });
        await db.SaveChangesAsync();
        var service = CreateService(db);
        var checkIn = DateTime.SpecifyKind(ApplyDate.ToDateTime(new TimeOnly(8, 0)), DateTimeKind.Unspecified);
        var checkOut = DateTime.SpecifyKind(ApplyDate.ToDateTime(new TimeOnly(14, 0)), DateTimeKind.Unspecified);

        var created = await service.CreateAsync(requester.Id,
            new CreateHrRequestRequest(HrRequestType.ATTENDANCE_EXPLANATION, ApplyDate, 1, null, null, checkIn, checkOut, "Quên chấm công."),
            new AuditLogContext(requester.Id, null));

        var expectedCheckIn = new DateTime(2026, 11, 20, 1, 0, 0, DateTimeKind.Utc);
        var expectedCheckOut = new DateTime(2026, 11, 20, 7, 0, 0, DateTimeKind.Utc);
        var stored = await db.HrRequests.AsNoTracking().SingleAsync(item => item.Id == created.Id);
        Assert.Equal(DateTimeKind.Utc, stored.CorrectCheckInAt!.Value.Kind);
        Assert.Equal(DateTimeKind.Utc, stored.CorrectCheckOutAt!.Value.Kind);
        Assert.Equal(expectedCheckIn, stored.CorrectCheckInAt);
        Assert.Equal(expectedCheckOut, stored.CorrectCheckOutAt);

        // Simulate a row materialized by Npgsql-less providers with an Unspecified kind, then approve it.
        var tracked = await db.HrRequests.SingleAsync(item => item.Id == created.Id);
        tracked.CorrectCheckInAt = checkIn;
        tracked.CorrectCheckOutAt = checkOut;
        await db.SaveChangesAsync();

        await service.ReviewAsync(admin.Id, created.Id,
            new HrRequestReviewRequest(HrRequestStatus.APPROVED, "Đã đối chiếu camera quầy."),
            new AuditLogContext(admin.Id, null));

        var record = await db.EmployeeWorkRecords.AsNoTracking().SingleAsync();
        Assert.Equal(DateTimeKind.Utc, record.CheckInAt!.Value.Kind);
        Assert.Equal(DateTimeKind.Utc, record.CheckOutAt!.Value.Kind);
        Assert.Equal(expectedCheckIn, record.CheckInAt);
        Assert.Equal(expectedCheckOut, record.CheckOutAt);
    }

    [Fact]
    public async Task ReviewAsync_rejects_attendance_explanation_approval_when_payroll_period_is_locked()
    {
        await using var db = CreateDbContext();
        var roles = SeedRoles(db);
        var requester = NewEmployee(roles[RoleName.CASHIER], "Requester", "requester@comicpos.vn", "NV-0001");
        var admin = NewEmployee(roles[RoleName.ADMIN], "Admin", "admin@comicpos.vn", "NV-0002");
        db.Employees.AddRange(requester, admin);
        db.EmployeeWorkRecords.Add(new EmployeeWorkRecordModel
        {
            EmployeeId = requester.Id,
            WorkDate = ApplyDate,
            ShiftNo = 1,
            AttendanceStatus = AttendanceStatus.INCOMPLETE
        });
        db.PayrollPeriods.Add(new PayrollPeriodModel
        {
            PeriodKey = "11/2026",
            Year = 2026,
            Month = 11,
            PayrollCode = "PAY-202611",
            AttendanceSourceCode = "ATT-202611",
            Status = PayrollPeriodStatus.APPROVED_UNPAID
        });
        var request = new HrRequestModel
        {
            Id = Guid.NewGuid(),
            RequestCode = "HR-20261120-LCK001",
            Type = HrRequestType.ATTENDANCE_EXPLANATION,
            RequesterId = requester.Id,
            ApplyDate = ApplyDate,
            ShiftNo = 1,
            CorrectCheckInAt = new DateTime(2026, 11, 20, 1, 0, 0, DateTimeKind.Utc),
            CorrectCheckOutAt = new DateTime(2026, 11, 20, 6, 0, 0, DateTimeKind.Utc),
            Reason = "Quên chấm công.",
            Status = HrRequestStatus.PENDING
        };
        db.HrRequests.Add(request);
        await db.SaveChangesAsync();

        var service = CreateService(db);
        await Assert.ThrowsAsync<ConflictException>(() => service.ReviewAsync(
            admin.Id, request.Id,
            new HrRequestReviewRequest(HrRequestStatus.APPROVED, "Đã duyệt."),
            new AuditLogContext(admin.Id, null)));
    }

    [Theory]
    [InlineData(false, -1)]
    [InlineData(false, 0)]
    [InlineData(true, 120)]
    [InlineData(false, 120)]
    public async Task ReviewAsync_validates_merged_times_before_mutation_and_blocks_paid_shifts(bool paid, int minutes)
    {
        await using var db = CreateDbContext();
        var roles = SeedRoles(db);
        var requester = NewEmployee(roles[RoleName.CASHIER], "Requester", "requester@test.io", "NV-0001");
        var admin = NewEmployee(roles[RoleName.ADMIN], "Admin", "admin@test.io", "NV-0002");
        db.Employees.AddRange(requester, admin);
        var checkIn = new DateTime(2026, 11, 20, 16, 0, 0, DateTimeKind.Utc);
        var originalCheckOut = checkIn.AddHours(1);
        var record = new EmployeeWorkRecordModel { EmployeeId = requester.Id, WorkDate = ApplyDate,
            ShiftNo = 1, CheckInAt = checkIn, CheckOutAt = originalCheckOut, WorkedMinutes = 60,
            PaymentStatus = paid ? WorkRecordPaymentStatus.PAID : WorkRecordPaymentStatus.UNPAID };
        var request = NewRequest(requester.Id, HrRequestStatus.PENDING);
        request.Type = HrRequestType.ATTENDANCE_EXPLANATION;
        request.CorrectCheckOutAt = checkIn.AddMinutes(minutes);
        db.EmployeeWorkRecords.Add(record);
        db.HrRequests.Add(request);
        await db.SaveChangesAsync();
        var service = CreateService(db);
        Task<HrRequestDto> Review() => service.ReviewAsync(admin.Id, request.Id,
            new HrRequestReviewRequest(HrRequestStatus.APPROVED, "Đối chiếu camera"), new AuditLogContext(admin.Id, null));
        if (paid) await Assert.ThrowsAsync<ConflictException>(Review);
        else if (minutes <= 0) await Assert.ThrowsAsync<BadRequestException>(Review);
        else
        {
            await Review();
            Assert.Equal(120, record.WorkedMinutes);
            Assert.Equal(checkIn.AddHours(2), record.CheckOutAt);
            return;
        }
        Assert.Equal(originalCheckOut, record.CheckOutAt);
        Assert.Equal(60, record.WorkedMinutes);
        Assert.Equal(HrRequestStatus.PENDING, request.Status);
        Assert.Empty(db.HrRequestHistories);
    }

    private static AppDbContext CreateDbContext()
        => new(new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString("N"))
            .ConfigureWarnings(warnings => warnings.Ignore(InMemoryEventId.TransactionIgnoredWarning))
            .Options);

    private static HrRequestService CreateService(AppDbContext db)
        => new(db, new UploadIntentService(db, new FakeCloudinaryService(), new AuditLogService(db)), new FakeCloudinaryService());

    private static Dictionary<RoleName, RoleModel> SeedRoles(AppDbContext db)
    {
        var roles = new Dictionary<RoleName, RoleModel>();
        foreach (var roleName in Enum.GetValues<RoleName>())
        {
            var role = new RoleModel { RoleName = roleName, IsActive = true };
            roles[roleName] = role;
            db.Roles.Add(role);
        }

        return roles;
    }

    private static EmployeeModel NewEmployee(
        RoleModel role,
        string fullName,
        string email,
        string code,
        EmployeeStatus status = EmployeeStatus.ACTIVE)
        => new()
        {
            Id = Guid.NewGuid(),
            Email = email,
            FullName = fullName,
            Password = "hashed-password",
            Phone = "0900000000",
            EmployeeCode = code,
            RoleId = role.Id,
            Role = role,
            Status = status
        };

    private static HrRequestModel NewRequest(Guid requesterId, HrRequestStatus status)
        => new()
        {
            Id = Guid.NewGuid(),
            RequestCode = $"HR-20261120-{Guid.NewGuid().ToString("N")[..6].ToUpperInvariant()}",
            Type = HrRequestType.LEAVE,
            RequesterId = requesterId,
            ApplyDate = ApplyDate,
            ShiftNo = 1,
            Reason = "Yêu cầu thử nghiệm.",
            Status = status,
            CreatedAt = DateTime.UtcNow
        };

    private sealed class FakeCloudinaryService : ICloudinaryService
    {
        public CloudinaryUploadPolicy GetPolicy(UploadOwnerType ownerType)
            => new("authenticated", "test-preset", "private/hr/requests");

        public CloudinaryUploadSignature CreateUploadSignature(UploadOwnerType ownerType, Guid intentId)
            => new("test-api-key", "https://api.cloudinary.com/v1_1/test/image/upload",
                $"cloud-bookstore/private/hr/requests/{intentId:N}", "cloud-bookstore/private/hr/requests",
                "test-preset", "authenticated", false, 1_735_689_100, "upload-signature");

        public bool VerifyUploadResponse(string publicImageId, long version, string responseSignature) => true;

        public string BuildImageUrl(string publicImageId, UploadOwnerType ownerType)
            => $"https://res.cloudinary.com/test/image/upload/{publicImageId}";

        public Task DestroyAsync(string publicImageId, UploadOwnerType ownerType, CancellationToken cancellationToken = default)
            => Task.CompletedTask;
    }
}
