using System.Reflection;
using backend.src.Controllers;
using backend.src.Data;
using backend.src.Dto.Settings;
using backend.src.Exceptions;
using backend.src.Models;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace backend.Tests.Services;

public sealed class SystemSettingsValidationTests
{
    public static IEnumerable<object[]> InvalidTiers()
    {
        var tier = ValidTier("SILVER");
        yield return [null!];
        yield return [tier with { MinSpend = -1 }];
        yield return [tier with { RentDiscountPct = -0.01m }];
        yield return [tier with { RentDiscountPct = 100.01m }];
        yield return [tier with { SaleDiscountPct = -0.01m }];
        yield return [tier with { SaleDiscountPct = 100.01m }];
        yield return [tier with { MaxBooks = 0 }];
        yield return [tier with { MaxBooks = -1 }];
        yield return [tier with { MaxRentalDays = 0 }];
        yield return [tier with { MaxRentalDays = -1 }];
        foreach (var name in new[] { "UNKNOWN", "", " ", "0", "1", "2", "999", "-1", "+1", "REGULAR, GOLD" })
            yield return [tier with { Name = name }];
        yield return [tier with { Name = null! }];
        yield return [tier with { Name = "regular" }];
    }

    [Theory]
    [MemberData(nameof(InvalidTiers))]
    public async Task UpdateMembershipPolicy_rejects_invalid_batch_without_partial_changes(MembershipTierItemDto invalid)
    {
        await using var db = CreateDbContext();
        await SeedAsync(db);
        var service = new SystemSettingsService(db, TimeProvider.System, new EphemeralDataProtectionProvider(), new(db));
        var before = await service.GetMembershipPolicyAsync();
        var request = new UpdateMembershipPolicyRequest([ValidTier("REGULAR"), invalid], "new reason");

        await Assert.ThrowsAsync<BadRequestException>(() => service.UpdateMembershipPolicyAsync(request, Guid.NewGuid()));

        Assert.False(db.ChangeTracker.HasChanges());
        Assert.Equal(0, await db.SaveChangesAsync());
        db.ChangeTracker.Clear();
        var after = await service.GetMembershipPolicyAsync();
        Assert.Equal(before.Tiers.ToArray(), after.Tiers.ToArray());
        Assert.Equal(before.ChangeReason, after.ChangeReason);
        Assert.Equal(before.LastUpdatedAt, after.LastUpdatedAt);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task UpdateMembershipPolicy_rejects_empty_tiers(bool nullTiers)
    {
        await using var db = CreateDbContext();
        var service = new SystemSettingsService(db, TimeProvider.System, new EphemeralDataProtectionProvider(), new(db));
        var request = new UpdateMembershipPolicyRequest(nullTiers ? null! : [], "reason");

        await Assert.ThrowsAsync<BadRequestException>(() => service.UpdateMembershipPolicyAsync(request, null));
        Assert.False(db.ChangeTracker.HasChanges());
        Assert.Empty(await db.SystemSettings.ToListAsync());
    }

    [Theory]
    [InlineData(0, 100)]
    [InlineData(100, 0)]
    public async Task UpdateMembershipPolicy_accepts_boundaries_and_case_insensitive_names(int rentDiscount, int saleDiscount)
    {
        await using var db = CreateDbContext();
        await SeedAsync(db);
        var actor = Guid.NewGuid();
        var regular = ValidTier("regular") with
        {
            MinSpend = 0,
            MaxBooks = 1,
            MaxRentalDays = 1,
            RentDiscountPct = 0,
            SaleDiscountPct = 0
        };
        var silver = ValidTier("silver") with
        {
            MinSpend = 1_000_000,
            MaxBooks = 2,
            MaxRentalDays = short.MaxValue,
            RentDiscountPct = rentDiscount,
            SaleDiscountPct = saleDiscount
        };
        var gold = ValidTier("gold") with
        {
            MinSpend = 3_000_000,
            MaxBooks = 3,
            MaxRentalDays = short.MaxValue,
            RentDiscountPct = rentDiscount,
            SaleDiscountPct = saleDiscount
        };
        var service = new SystemSettingsService(db, TimeProvider.System, new EphemeralDataProtectionProvider(), new(db));

        var result = await service.UpdateMembershipPolicyAsync(new([regular, silver, gold], "updated reason"), actor);

        var updated = Assert.Single(result.Tiers, t => t.Name == "SILVER");
        Assert.Equal(silver.MinSpend, updated.MinSpend);
        Assert.Equal(silver.MaxBooks, updated.MaxBooks);
        Assert.Equal(silver.MaxRentalDays, updated.MaxRentalDays);
        Assert.Equal(silver.RentDiscountPct, updated.RentDiscountPct);
        Assert.Equal(silver.SaleDiscountPct, updated.SaleDiscountPct);
        Assert.Equal("updated reason", result.ChangeReason);
        Assert.Equal(actor, (await db.SystemSettings.SingleAsync()).UpdatedBy);
        Assert.Equal(3, result.Tiers.Count);
    }

    [Fact]
    public async Task UpdateMembershipPolicy_rejects_invalid_tier_ordering_without_changes()
    {
        await using var db = CreateDbContext();
        await SeedAsync(db);
        var service = new SystemSettingsService(db, TimeProvider.System, new EphemeralDataProtectionProvider(), new(db));

        var regular = ValidTier("REGULAR") with { MinSpend = 0, MaxBooks = 3, MaxRentalDays = 14, RentDiscountPct = 0, SaleDiscountPct = 0 };
        var silver = ValidTier("SILVER") with { MinSpend = 1_000_000, MaxBooks = 5, MaxRentalDays = 21, RentDiscountPct = 5, SaleDiscountPct = 5 };
        var gold = ValidTier("GOLD") with { MinSpend = 3_000_000, MaxBooks = 8, MaxRentalDays = 30, RentDiscountPct = 10, SaleDiscountPct = 10 };

        var invalidSets = new[]
        {
            // REGULAR.MinSpend != 0
            new[] { regular with { MinSpend = 100_000 }, silver, gold },
            // SILVER.MinSpend >= GOLD.MinSpend
            new[] { regular, silver with { MinSpend = 3_000_000 }, gold },
            // Decreasing MaxBooks
            new[] { regular, silver with { MaxBooks = 2 }, gold },
            // Decreasing MaxRentalDays
            new[] { regular, silver, gold with { MaxRentalDays = 15 } },
            // Decreasing RentDiscountPct
            new[] { regular, silver with { RentDiscountPct = 12 }, gold },
            // Decreasing SaleDiscountPct
            new[] { regular, silver, gold with { SaleDiscountPct = 3 } },
        };

        foreach (var set in invalidSets)
        {
            await Assert.ThrowsAsync<BadRequestException>(() =>
                service.UpdateMembershipPolicyAsync(new(set, "invalid ordering"), Guid.NewGuid()));
            await Assert.ThrowsAsync<BadRequestException>(() =>
                service.PreviewMembershipPolicyImpactAsync(new(set)));
        }

        Assert.False(db.ChangeTracker.HasChanges());
    }

    [Fact]
    public async Task PreviewAndUpdateMembershipPolicy_recalculates_existing_customer_tiers_and_audits()
    {
        await using var db = CreateDbContext();
        await SeedAsync(db);
        var regularTier = await db.MembershipTiers.SingleAsync(t => t.Name == MembershipTierName.REGULAR);
        var silverTier = await db.MembershipTiers.SingleAsync(t => t.Name == MembershipTierName.SILVER);
        var goldTier = await db.MembershipTiers.SingleAsync(t => t.Name == MembershipTierName.GOLD);

        var c1 = new CustomerModel { Id = Guid.NewGuid(), FullName = "Khách 1", Phone = "0901111111", TierId = regularTier.Id, EligibleSpend = 500_000 };
        var c2 = new CustomerModel { Id = Guid.NewGuid(), FullName = "Khách 2", Phone = "0902222222", TierId = silverTier.Id, EligibleSpend = 1_500_000 };
        var c3 = new CustomerModel { Id = Guid.NewGuid(), FullName = "Khách 3", Phone = "0903333333", TierId = goldTier.Id, EligibleSpend = 2_500_000 };
        db.Customers.AddRange(c1, c2, c3);
        await db.SaveChangesAsync();

        var service = new SystemSettingsService(db, TimeProvider.System, new EphemeralDataProtectionProvider(), new(db));

        // New thresholds: Silver >= 400k (c1 upgrades), Gold >= 4M (c3 downgrades), c2 stays Silver
        var newTiers = new[]
        {
            ValidTier("REGULAR") with { MinSpend = 0, MaxBooks = 3, MaxRentalDays = 14, RentDiscountPct = 0, SaleDiscountPct = 0 },
            ValidTier("SILVER") with { MinSpend = 400_000, MaxBooks = 5, MaxRentalDays = 21, RentDiscountPct = 5, SaleDiscountPct = 5 },
            ValidTier("GOLD") with { MinSpend = 4_000_000, MaxBooks = 8, MaxRentalDays = 30, RentDiscountPct = 10, SaleDiscountPct = 10 },
        };

        // Preview does not mutate DB
        var preview = await service.PreviewMembershipPolicyImpactAsync(new(newTiers));
        Assert.Equal(3, preview.TotalCustomers);
        Assert.Equal(2, preview.AffectedCustomers);
        Assert.Equal(1, preview.UpgradedCount);
        Assert.Equal(1, preview.DowngradedCount);
        Assert.Equal(0, preview.RegularCount);
        Assert.Equal(3, preview.SilverCount);
        Assert.Equal(0, preview.GoldCount);
        Assert.Equal(regularTier.Id, (await db.Customers.AsNoTracking().SingleAsync(c => c.Id == c1.Id)).TierId);

        // Save recalculates all customer tiers in DB + audits
        await service.UpdateMembershipPolicyAsync(new(newTiers, "Điều chỉnh ngưỡng Bạc/Vàng"), Guid.NewGuid());
        Assert.Equal(silverTier.Id, (await db.Customers.AsNoTracking().SingleAsync(c => c.Id == c1.Id)).TierId);
        Assert.Equal(silverTier.Id, (await db.Customers.AsNoTracking().SingleAsync(c => c.Id == c2.Id)).TierId);
        Assert.Equal(silverTier.Id, (await db.Customers.AsNoTracking().SingleAsync(c => c.Id == c3.Id)).TierId);

        var audit = await db.AuditLogs.SingleAsync(a => a.Action == "SETTINGS_MEMBERSHIP_UPDATED");
        Assert.Contains("\"recalculatedCustomers\":2", audit.AfterData);
        Assert.Contains("\"upgradedCount\":1", audit.AfterData);
        Assert.Contains("\"downgradedCount\":1", audit.AfterData);
    }

    [Fact]
    public void GetRbacMatrix_requires_only_admin()
    {
        var method = typeof(SettingsController).GetMethod(nameof(SettingsController.GetRbacMatrix))!;
        var authorize = Assert.Single(method.GetCustomAttributes<AuthorizeAttribute>());

        Assert.Equal(nameof(RoleName.ADMIN), authorize.Roles);
        Assert.Empty(method.GetCustomAttributes<AllowAnonymousAttribute>());
    }

    private static MembershipTierItemDto ValidTier(string name)
        => new(name, name, 1, 123, null, 4, 15, 5m, 10m, "");

    private static AppDbContext CreateDbContext()
        => new(new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString("N")).Options);

    private static async Task SeedAsync(AppDbContext db)
    {
        foreach (var name in Enum.GetValues<MembershipTierName>())
            db.MembershipTiers.Add(new MembershipTierModel
            {
                Name = name,
                RankOrder = (short)((int)name + 1),
                MinSpend = (int)name * 1_000_000L,
                MaxBooks = 3,
                MaxRentalDays = 14
            });
        db.SystemSettings.Add(new SystemSettingModel
        {
            Key = "membership.last_change_reason",
            Description = "original reason"
        });
        await db.SaveChangesAsync();
    }
}
