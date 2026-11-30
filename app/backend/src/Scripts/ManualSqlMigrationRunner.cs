using Npgsql;

namespace backend.src.Scripts;

public static class ManualSqlMigrationRunner
{
    public static async Task ApplyPosHrmAsync(
        string connectionString,
        string contentRoot,
        CancellationToken cancellationToken = default)
    {
        var path = Path.Combine(contentRoot, "sql", "POS-HRM-API-IMPLEMENTATION-001.sql");
        var sql = await File.ReadAllTextAsync(path, cancellationToken);

        await using var connection = new NpgsqlConnection(connectionString);
        await connection.OpenAsync(cancellationToken);

        await using var command = new NpgsqlCommand(sql, connection)
        {
            CommandTimeout = 360
        };
        await command.ExecuteNonQueryAsync(cancellationToken);
    }
}
