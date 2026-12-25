using backend.src.Data;
using backend.src.Dto.AuditLogDto;
using backend.src.Dto.BookCopyDto;
using backend.src.Dto.InventoryAdjustmentDto;
using backend.src.Dto.InventoryCountDto;
using backend.src.Dto.StockOutDto;
using backend.src.Exceptions;
using backend.src.Infrastructure;
using backend.src.Models;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Logging.Abstractions;
using Npgsql;
using Xunit;

namespace backend.Tests.Services;

public sealed class InventoryCountPostgresTests : IAsyncLifetime
{
    private string? connection;
    private readonly Guid actor = Guid.NewGuid();
    private readonly Guid admin = Guid.NewGuid();
    private readonly Guid copyId = Guid.NewGuid();
    private readonly Guid secondCopyId = Guid.NewGuid();
    private AuditLogContext Actor => new(actor, null);

    private sealed class InventoryPostgresFact : FactAttribute
    {
        public InventoryPostgresFact()
        {
            if (string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("CLOUDBOOK_INVENTORY_TEST_POSTGRES")))
                Skip = "Set CLOUDBOOK_INVENTORY_TEST_POSTGRES for disposable PostgreSQL inventory tests.";
        }
    }
    private sealed class InventoryPostgresTheory : TheoryAttribute
    {
        public InventoryPostgresTheory()
        {
            if (string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("CLOUDBOOK_INVENTORY_TEST_POSTGRES")))
                Skip = "Set CLOUDBOOK_INVENTORY_TEST_POSTGRES for disposable PostgreSQL inventory tests.";
        }
    }
    private AppDbContext Db(params IInterceptor[] interceptors) => new(new DbContextOptionsBuilder<AppDbContext>()
        .UseNpgsql(connection ?? throw new InvalidOperationException("PostgreSQL test connection is required."))
        .AddInterceptors(interceptors).Options);
    private static InventoryCountService Counts(AppDbContext db) => new(db, new AuditLogService(db));
    private static InventoryAdjustmentService Adjustments(AppDbContext db) => new(db, new AuditLogService(db),
        NullLogger<InventoryAdjustmentService>.Instance, TimeProvider.System);

    public async Task InitializeAsync()
    {
        var source = Environment.GetEnvironmentVariable("CLOUDBOOK_INVENTORY_TEST_POSTGRES");
        if (string.IsNullOrWhiteSpace(source)) return;
        connection = new NpgsqlConnectionStringBuilder(source) { Database = $"inventory_tests_{Guid.NewGuid():N}", Pooling = false }.ConnectionString;
        await using var db = Db();
        await db.Database.EnsureCreatedAsync();
        var role = new RoleModel { RoleName = RoleName.INVENTORY_MANAGER, IsActive = true };
        var employee = new EmployeeModel { Id = actor, RoleId = role.Id, FullName = "Warehouse", Email = "inventory@test.io", Status = EmployeeStatus.ACTIVE };
        var title = new TitleModel { Name = "Inventory test", IsActive = true };
        var edition = new EditionModel { TitleId = title.Id, CoverPrice = 50000, IsActive = true };
        var receipt = new StockReceiptModel { Code = "IN-TEST", CreatedBy = actor };
        var line = new StockReceiptLineModel { ReceiptId = receipt.Id, EditionId = edition.Id, Quantity = 2 };
        var adminRole = new RoleModel { RoleName = RoleName.ADMIN, IsActive = true };
        var adminEmployee = new EmployeeModel { Id = admin, RoleId = adminRole.Id, FullName = "Admin", Email = "admin@test.io", Status = EmployeeStatus.ACTIVE };
        db.AddRange(role, employee, adminRole, adminEmployee, title, edition, receipt, line);
        db.BookCopies.AddRange(new[] { (copyId, "BC-PG-01"), (secondCopyId, "BC-PG-02") }.Select(item => new BookCopyModel
        {
            Id = item.Item1, CopyBarcode = item.Item2, EditionId = edition.Id, ReceiptLineId = line.Id,
            Status = BookCopyStatus.AVAILABLE, ConditionGrade = ConditionGrade.A, SellingPrice = 50000, RentalRate = 2000
        }));
        await db.SaveChangesAsync();
    }
    public async Task DisposeAsync()
    {
        if (connection is null) return;
        await using var db = Db();
        await db.Database.EnsureDeletedAsync();
    }

    [InventoryPostgresTheory]
    [InlineData("adjustment")]
    [InlineData("stock-out")]
    [InlineData("manual-status")]
    public async Task Opening_count_cannot_overtake_a_validated_copy_write(string operation)
    {
        var gate = new BeforeFirstWrite();
        await using var writer = Db(gate);
        var audit = new AuditLogService(writer);
        Task operationTask;
        if (operation == "adjustment")
            operationTask = Adjustments(writer).CreateAsync(new CreateInventoryAdjustmentRequestDto(
                CopyId: copyId, RequestedStatus: BookCopyStatus.LOST, Reason: "Đề nghị kiểm tra"), Actor);
        else if (operation == "stock-out")
            operationTask = new StockOutService(writer, audit).CreateStockOutAsync(
                new CreateStockOutRequest("DISPOSAL_DAMAGED", "Sách hư hỏng", Lines: [new("BC-PG-01")]), false, Actor);
        else
        {
            var cloudinary = new NoImages();
            operationTask = new BookCopyService(writer, audit, new UploadIntentService(writer, cloudinary, audit),
                cloudinary, NullLogger<BookCopyService>.Instance).UpdateBookCopyStatusAsync(copyId,
                new UpdateBookCopyStatusRequest(BookCopyStatus.DAMAGED, "Kiểm tra tình trạng"), true, Actor);
        }
        await gate.Arrived.Task.WaitAsync(TimeSpan.FromSeconds(10));
        Exception? countError;
        await using (var counter = Db())
        {
            await counter.Database.OpenConnectionAsync();
            await counter.Database.ExecuteSqlRawAsync("SET lock_timeout = '400ms'");
            try
            {
                countError = await Record.ExceptionAsync(() => Counts(counter).CreateAsync(new(CopyIds: [copyId]), Actor));
            }
            finally { gate.Release.TrySetResult(); }
        }
        await operationTask;
        Assert.NotNull(countError);
        Assert.True(countError is ConflictException || countError.GetBaseException() is PostgresException
            { SqlState: PostgresErrorCodes.LockNotAvailable }, countError.ToString());
        await using var verify = Db();
        Assert.Empty(await verify.InventoryCounts.ToListAsync());
        Assert.Equal(operation == "manual-status" ? BookCopyStatus.DAMAGED : operation == "stock-out"
            ? BookCopyStatus.INVENTORY_LOCKED : BookCopyStatus.AVAILABLE,
            (await verify.BookCopies.FindAsync(copyId))!.Status);
    }

    [InventoryPostgresFact]
    public async Task Concurrent_scans_are_serialized_and_duplicate_scan_does_not_increment_count()
    {
        Guid id;
        await using (var db = Db()) id = (await Counts(db).CreateAsync(new(CopyIds: [copyId, secondCopyId]), Actor)).Id;
        await using var first = Db();
        await using var second = Db();
        await Task.WhenAll(Counts(first).ScanCopyAsync(id, new("BC-PG-01"), Actor), Counts(second).ScanCopyAsync(id, new("BC-PG-02"), Actor));
        await using var verify = Db();
        Assert.Equal(2, (await Counts(verify).GetByIdAsync(id)).ScannedCount);
        await Assert.ThrowsAsync<ConflictException>(() => Counts(verify).ScanCopyAsync(id, new("BC-PG-01"), Actor));
        Assert.Equal(2, (await Counts(verify).GetByIdAsync(id)).ScannedCount);
    }

    [InventoryPostgresFact]
    public async Task Concurrent_opening_of_same_scope_has_one_owner_and_cancel_restores_copy()
    {
        await using var first = Db();
        await using var second = Db();
        var errors = await Task.WhenAll(Record.ExceptionAsync(() => Counts(first).CreateAsync(new(CopyIds: [copyId]), Actor)),
            Record.ExceptionAsync(() => Counts(second).CreateAsync(new(CopyIds: [copyId]), Actor)));
        Assert.Single(errors, e => e is null);
        Assert.Single(errors, e => e is ConflictException);
        await using var verify = Db();
        var count = await verify.InventoryCounts.SingleAsync();
        await Counts(verify).CancelAsync(count.Id, Actor);
        await using var fresh = Db();
        Assert.Equal(BookCopyStatus.AVAILABLE, (await fresh.BookCopies.FindAsync(copyId))!.Status);
    }

    [InventoryPostgresTheory]
    [InlineData("reject")]
    [InlineData("cancel")]
    [InlineData("apply")]
    public async Task Closed_count_adjustments_restore_or_apply_copy_with_audit(string decision)
    {
        Guid countId;
        await using (var db = Db()) countId = (await Counts(db).CreateAsync(new(CopyIds: [copyId]), Actor)).Id;
        await using (var db = Db()) await Counts(db).ScanCopyAsync(countId, new("BC-PG-01", BookCopyStatus.DAMAGED), Actor);
        await using (var db = Db()) await Counts(db).CloseAsync(countId, new(), Actor);
        Guid requestId;
        await using (var db = Db()) requestId = (await db.InventoryAdjustmentRequests.SingleAsync()).Id;
        await using (var db = Db())
        {
            if (decision == "cancel") await Adjustments(db).CancelAsync(requestId, new("Nhầm tình trạng"), false, Actor);
            else await Adjustments(db).UpdateStatusAsync(requestId, new(decision == "apply"
                ? InventoryAdjustmentStatus.APPLIED : InventoryAdjustmentStatus.REJECTED, "Đã kiểm tra"), true, new(admin, null));
        }
        await using var verify = Db();
        Assert.Equal(decision == "apply" ? BookCopyStatus.DAMAGED : BookCopyStatus.AVAILABLE,
            (await verify.BookCopies.FindAsync(copyId))!.Status);
        Assert.True(await verify.AuditLogs.AnyAsync(a => a.EntityId == copyId && a.Action == "BOOK_COPY_STATUS_CHANGE"));
    }

    [InventoryPostgresFact]
    public async Task Count_number_collision_returns_conflict_and_rolls_back_the_losing_lock()
    {
        var gate = new BeforeFirstWrite();
        await using var first = Db(gate);
        var firstTask = Record.ExceptionAsync(() => Counts(first).CreateAsync(new(CopyIds: [copyId]), Actor));
        await gate.Arrived.Task.WaitAsync(TimeSpan.FromSeconds(10));
        try
        {
            await using var second = Db();
            await Counts(second).CreateAsync(new(CopyIds: [secondCopyId]), Actor);
        }
        finally { gate.Release.TrySetResult(); }
        Assert.IsType<ConflictException>(await firstTask);
        await using var verify = Db();
        Assert.Equal(BookCopyStatus.AVAILABLE, (await verify.BookCopies.FindAsync(copyId))!.Status);
        Assert.Equal(BookCopyStatus.INVENTORY_LOCKED, (await verify.BookCopies.FindAsync(secondCopyId))!.Status);
        Assert.Single(await verify.InventoryCounts.ToListAsync());
    }

    private sealed class BeforeFirstWrite : SaveChangesInterceptor
    {
        private bool paused;
        public TaskCompletionSource Arrived { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
        public TaskCompletionSource Release { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
        public override async ValueTask<InterceptionResult<int>> SavingChangesAsync(DbContextEventData eventData,
            InterceptionResult<int> result, CancellationToken cancellationToken = default)
        {
            if (!paused)
            {
                paused = true;
                Arrived.TrySetResult();
                await Release.Task.WaitAsync(TimeSpan.FromSeconds(10), cancellationToken);
            }
            return result;
        }
    }
    private sealed class NoImages : ICloudinaryService
    {
        public CloudinaryUploadPolicy GetPolicy(UploadOwnerType ownerType) => throw new NotSupportedException();
        public backend.src.Dto.UploadDto.CloudinaryUploadSignature CreateUploadSignature(UploadOwnerType ownerType, Guid intentId) => throw new NotSupportedException();
        public bool VerifyUploadResponse(string publicImageId, long version, string responseSignature) => false;
        public string BuildImageUrl(string publicImageId, UploadOwnerType ownerType) => throw new NotSupportedException();
        public Task DestroyAsync(string publicImageId, UploadOwnerType ownerType, CancellationToken cancellationToken = default) => Task.CompletedTask;
    }
}
