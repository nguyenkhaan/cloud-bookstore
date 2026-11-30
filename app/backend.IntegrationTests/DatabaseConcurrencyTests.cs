using Xunit;

namespace backend.IntegrationTests;

public sealed class DatabaseConcurrencyTests
{
    [Fact]
    public void ConnectionGuard_RejectsRemoteHost()
    {
        var exception = Assert.Throws<InvalidOperationException>(() =>
            PostgresConnectionGuard.Validate(
                "Host=db.example.com;Database=cloudbookstore_test;Username=test;Password=test"));

        Assert.Contains("localhost", exception.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void ConnectionGuard_RejectsDatabaseWithoutTestMarker()
    {
        var exception = Assert.Throws<InvalidOperationException>(() =>
            PostgresConnectionGuard.Validate(
                "Host=localhost;Database=cloudbookstore;Username=test;Password=test"));

        Assert.Contains("test", exception.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void ConnectionGuard_RejectsProductionNameEndingInLatest()
    {
        Assert.Throws<InvalidOperationException>(() =>
            PostgresConnectionGuard.Validate(
                "Host=localhost;Database=cloudbookstore_latest;Username=test;Password=test"));
    }

    [PostgresFact]
    public async Task TransactionRollback_ReleasesAdvisoryLockForAnotherConnection()
    {
        Assert.True(await PostgresFixture.ServerVersionAsync() >= 170000);

        var key1 = Random.Shared.Next();
        var key2 = Random.Shared.Next();
        await using var observer = await PostgresFixture.OpenConnectionAsync();
        await using (var first = await PostgresFixture.BeginTransactionAsync())
        {
            await first.AcquireAdvisoryLockAsync(key1, key2);
            Assert.False(await PostgresFixture.TryAdvisoryLockAsync(observer, key1, key2));
        }

        Assert.True(await PostgresFixture.TryAdvisoryLockAsync(observer, key1, key2));
    }
}
