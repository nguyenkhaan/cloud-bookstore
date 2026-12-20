using System.Net;
using System.Net.Sockets;
using backend.src.Infrastructure.PayOs;
using Xunit;

namespace backend.Tests.Infrastructure;

public class PayOsSocketsHandlerTests
{
    [Fact]
    public async Task ConnectAddressesAsync_falls_back_to_ipv4_when_ipv6_is_unreachable_or_refused()
    {
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        var port = ((IPEndPoint)listener.LocalEndpoint).Port;
        var acceptTask = listener.AcceptSocketAsync();

        var addresses = new[]
        {
            IPAddress.IPv6Loopback,
            IPAddress.Loopback,
        };

        await using var stream = await PayOsSocketsHandler.ConnectAddressesAsync(
            addresses,
            port,
            TimeSpan.FromMilliseconds(50),
            CancellationToken.None);

        using var accepted = await acceptTask;
        Assert.NotNull(stream);
        Assert.True(accepted.Connected);
    }

    [Fact]
    public async Task ConnectAddressesAsync_connects_promptly_when_ipv6_stalls()
    {
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        var port = ((IPEndPoint)listener.LocalEndpoint).Port;
        var acceptTask = listener.AcceptSocketAsync();

        // RFC 3849 documentation prefix does not route locally and simulates an unreachable/stalled IPv6 peer.
        var addresses = new[]
        {
            IPAddress.Parse("2001:db8::1"),
            IPAddress.Loopback,
        };

        await using var stream = await PayOsSocketsHandler.ConnectAddressesAsync(
            addresses,
            port,
            TimeSpan.FromMilliseconds(50),
            CancellationToken.None);

        using var accepted = await acceptTask;
        Assert.NotNull(stream);
        Assert.True(accepted.Connected);
    }

    [Fact]
    public async Task ConnectAddressesAsync_throws_host_not_found_when_no_usable_addresses()
    {
        var exception = await Assert.ThrowsAsync<SocketException>(() =>
            PayOsSocketsHandler.ConnectAddressesAsync([], 443, TimeSpan.FromMilliseconds(50), CancellationToken.None).AsTask());

        Assert.Equal(SocketError.HostNotFound, exception.SocketErrorCode);
    }

    [Fact]
    public async Task ConnectAddressesAsync_throws_operation_canceled_when_token_is_canceled_after_ipv6_failure()
    {
        using var cts = new CancellationTokenSource();
        var addresses = new[]
        {
            IPAddress.Parse("2001:db8::1"),
            IPAddress.Loopback,
        };

        var connectTask = PayOsSocketsHandler.ConnectAddressesAsync(
            addresses,
            1,
            TimeSpan.FromMilliseconds(200),
            cts.Token).AsTask();
        cts.Cancel();

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => connectTask);
    }

    [Fact]
    public async Task ConnectAddressesAsync_connects_with_zero_head_start_when_both_families_race()
    {
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        var port = ((IPEndPoint)listener.LocalEndpoint).Port;
        var acceptTask = listener.AcceptSocketAsync();

        var addresses = new[]
        {
            IPAddress.IPv6Loopback,
            IPAddress.Loopback,
        };

        await using var stream = await PayOsSocketsHandler.ConnectAddressesAsync(
            addresses,
            port,
            TimeSpan.Zero,
            CancellationToken.None);

        using var accepted = await acceptTask;
        Assert.NotNull(stream);
        Assert.True(accepted.Connected);
    }

    [Fact]
    public async Task ConnectAddressesAsync_connects_when_only_ipv4_addresses_are_present()
    {
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        var port = ((IPEndPoint)listener.LocalEndpoint).Port;
        var acceptTask = listener.AcceptSocketAsync();

        await using var stream = await PayOsSocketsHandler.ConnectAddressesAsync(
            [IPAddress.Loopback],
            port,
            TimeSpan.FromMilliseconds(50),
            CancellationToken.None);

        using var accepted = await acceptTask;
        Assert.NotNull(stream);
        Assert.True(accepted.Connected);
    }
}
