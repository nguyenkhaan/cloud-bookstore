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
}
