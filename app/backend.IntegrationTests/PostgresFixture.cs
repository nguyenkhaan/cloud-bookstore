using Npgsql;
using Xunit;

namespace backend.IntegrationTests;

public sealed class PostgresFactAttribute : FactAttribute
{
    public PostgresFactAttribute()
    {
        if (string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("TEST_POSTGRES_CONNECTION")))
            Skip = "Set TEST_POSTGRES_CONNECTION to a disposable local PostgreSQL test database.";
    }
}

public static class PostgresConnectionGuard
{
    public static string Validate(string connectionString)
    {
        var builder = new NpgsqlConnectionStringBuilder(connectionString);
        if (builder.Host is not ("localhost" or "127.0.0.1" or "::1"))
            throw new InvalidOperationException("TEST_POSTGRES_CONNECTION must use localhost or loopback.");
        var hasTestMarker = builder.Database?
            .Split(['_', '-', '.'], StringSplitOptions.RemoveEmptyEntries)
            .Any(marker => marker.Equals("test", StringComparison.OrdinalIgnoreCase) ||
                           marker.Equals("tests", StringComparison.OrdinalIgnoreCase) ||
                           marker.Equals("integration", StringComparison.OrdinalIgnoreCase)) == true;
        if (!hasTestMarker)
            throw new InvalidOperationException("TEST_POSTGRES_CONNECTION database name must include a standalone test, tests, or integration marker.");

        return builder.ConnectionString;
    }
}

public static class PostgresFixture
{
    public static async Task<NpgsqlConnection> OpenConnectionAsync()
    {
        var value = Environment.GetEnvironmentVariable("TEST_POSTGRES_CONNECTION");
        if (string.IsNullOrWhiteSpace(value))
            throw new InvalidOperationException("Set TEST_POSTGRES_CONNECTION to a disposable local PostgreSQL test database.");

        var connection = new NpgsqlConnection(PostgresConnectionGuard.Validate(value));
        await connection.OpenAsync();
        return connection;
    }

    public static async Task<int> ServerVersionAsync()
    {
        await using var connection = await OpenConnectionAsync();
        await using var command = new NpgsqlCommand("SELECT current_setting('server_version_num')::integer", connection);
        return (int)(await command.ExecuteScalarAsync())!;
    }

    public static async Task<PostgresTransactionScope> BeginTransactionAsync()
    {
        var connection = await OpenConnectionAsync();
        try
        {
            return new PostgresTransactionScope(connection, await connection.BeginTransactionAsync());
        }
        catch
        {
            await connection.DisposeAsync();
            throw;
        }
    }

    public static async Task<bool> TryAdvisoryLockAsync(NpgsqlConnection connection, int key1, int key2)
    {
        await using var command = new NpgsqlCommand("SELECT pg_try_advisory_xact_lock(@key1, @key2)", connection);
        command.Parameters.AddWithValue("key1", key1);
        command.Parameters.AddWithValue("key2", key2);
        return (bool)(await command.ExecuteScalarAsync())!;
    }
}

public sealed class PostgresTransactionScope(NpgsqlConnection connection, NpgsqlTransaction transaction) : IAsyncDisposable
{
    public async Task AcquireAdvisoryLockAsync(int key1, int key2)
    {
        await using var command = new NpgsqlCommand("SELECT pg_advisory_xact_lock(@key1, @key2)", connection, transaction);
        command.Parameters.AddWithValue("key1", key1);
        command.Parameters.AddWithValue("key2", key2);
        await command.ExecuteNonQueryAsync();
    }

    public async ValueTask DisposeAsync()
    {
        try
        {
            await transaction.RollbackAsync();
        }
        finally
        {
            await transaction.DisposeAsync();
            await connection.DisposeAsync();
        }
    }
}
