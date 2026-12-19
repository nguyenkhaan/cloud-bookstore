using backend.src.Data;
using backend.src.Models;
using backend.src.Models.Enums;
using backend.src.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace backend.Tests.Services;

public sealed class CashSessionPostgresTests
{
    [Fact]
    public async Task Model_keeps_single_open_index_filter_in_the_relational_model()
    {
        await using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseInMemoryDatabase($"cash-index-{Guid.NewGuid()}").Options);
        var index = db.Model.FindEntityType(typeof(CashSessionModel))?.GetIndexes().Single(x => x.GetDatabaseName() == "uq_cash_single_open");
        Assert.Equal("\"Status\" <> 'CLOSED'", index?.GetFilter());
    }
}
