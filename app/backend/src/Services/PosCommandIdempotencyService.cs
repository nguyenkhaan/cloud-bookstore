using System.Security.Cryptography;
using System.Text.Json;
using backend.src.Data;
using backend.src.Exceptions;
using backend.src.Models;
using Microsoft.EntityFrameworkCore;

namespace backend.src.Services;

public sealed class PosCommandIdempotencyService(AppDbContext dbContext)
{
    public async Task<IdempotencyStartResult> BeginAsync<TPayload>(
        Guid actorId,
        string operation,
        string idempotencyKey,
        TPayload payload,
        CancellationToken cancellationToken = default)
    {
        EnsureTransaction();
        if (actorId == Guid.Empty || string.IsNullOrWhiteSpace(operation) || operation.Length > 100)
            throw new ConflictException("A valid command actor and operation are required.");
        if (string.IsNullOrWhiteSpace(idempotencyKey) || idempotencyKey.Length > 120)
            throw new ConflictException("Idempotency-Key must contain between 1 and 120 characters.");

        var requestSha256 = ComputeRequestSha256(payload);
        var id = Guid.NewGuid();
        var inserted = await dbContext.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO public.pos_command_idempotency
                ("Id", "ActorId", "Operation", "IdempotencyKey", "RequestSha256")
            VALUES ({id}, {actorId}, {operation}, {idempotencyKey}, {requestSha256})
            ON CONFLICT ("ActorId", "Operation", "IdempotencyKey") DO NOTHING
            """, cancellationToken);

        var command = await dbContext.PosCommandIdempotencies.AsNoTracking().SingleAsync(
            item => item.ActorId == actorId && item.Operation == operation && item.IdempotencyKey == idempotencyKey,
            cancellationToken);
        if (!string.Equals(command.RequestSha256, requestSha256, StringComparison.Ordinal))
            throw new ConflictException("Idempotency-Key was already used with a different request payload.");
        if (inserted == 1)
            return new IdempotencyStartResult(command.Id, false, null, null);
        if (command.CompletedAt is null || command.ResourceId is null || command.ResourceType is null)
            throw new ConflictException("This command with the same Idempotency-Key is still in progress.");

        return new IdempotencyStartResult(command.Id, true, command.ResourceType, command.ResourceId);
    }

    public async Task CompleteAsync(
        Guid commandId,
        string resourceType,
        Guid resourceId,
        CancellationToken cancellationToken = default)
    {
        EnsureTransaction();
        if (commandId == Guid.Empty || resourceId == Guid.Empty || string.IsNullOrWhiteSpace(resourceType) || resourceType.Length > 80)
            throw new ConflictException("A valid command and result resource are required.");

        var completed = await dbContext.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE public.pos_command_idempotency
            SET "ResourceType" = {resourceType}, "ResourceId" = {resourceId}, "CompletedAt" = now()
            WHERE "Id" = {commandId} AND "CompletedAt" IS NULL
            """, cancellationToken);
        if (completed == 0)
            throw new ConflictException("The idempotency record is missing or has already completed.");
    }

    public static string ComputeRequestSha256<TPayload>(TPayload payload)
    {
        var payloadType = payload is null ? typeof(TPayload) : payload.GetType();
        var json = JsonSerializer.SerializeToUtf8Bytes(payload, payloadType);
        return Convert.ToHexString(SHA256.HashData(json)).ToLowerInvariant();
    }

    private void EnsureTransaction()
    {
        if (dbContext.Database.CurrentTransaction is null)
            throw new InvalidOperationException("Idempotency records must share the command's database transaction.");
    }
}

public sealed record IdempotencyStartResult(Guid Id, bool IsReplay, string? ResourceType, Guid? ResourceId);
