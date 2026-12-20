using System.Net;
using System.Net.Sockets;
using System.Runtime.ExceptionServices;

namespace backend.src.Infrastructure.PayOs;

/// <summary>
/// Provides a SocketsHttpHandler with dual-stack Happy Eyeballs connect racing
/// so unreachable IPv6 routes fall back promptly to IPv4 instead of stalling until HttpClient.Timeout.
/// </summary>
public static class PayOsSocketsHandler
{
    private static readonly TimeSpan DefaultHeadStart = TimeSpan.FromMilliseconds(250);

    public static SocketsHttpHandler Create(TimeSpan? headStart = null)
    {
        var delay = headStart ?? DefaultHeadStart;
        return new SocketsHttpHandler
        {
            AllowAutoRedirect = false,
            UseCookies = false,
            ConnectCallback = (context, ct) => ConnectAsync(context.DnsEndPoint, delay, ct),
        };
    }

    private static async ValueTask<Stream> ConnectAsync(DnsEndPoint endPoint, TimeSpan headStart, CancellationToken ct)
    {
        var addresses = IPAddress.TryParse(endPoint.Host, out var literal)
            ? [literal]
            : await Dns.GetHostAddressesAsync(endPoint.Host, ct);

        return await ConnectAddressesAsync(addresses, endPoint.Port, headStart, ct);
    }

    internal static async ValueTask<Stream> ConnectAddressesAsync(
        IPAddress[] addresses,
        int port,
        TimeSpan headStart,
        CancellationToken ct)
    {
        var ipv6 = addresses.Where(ip => ip.AddressFamily == AddressFamily.InterNetworkV6).ToArray();
        var ipv4 = addresses.Where(ip => ip.AddressFamily == AddressFamily.InterNetwork).ToArray();

        if (ipv6.Length == 0 && ipv4.Length == 0)
        {
            throw new SocketException((int)SocketError.HostNotFound);
        }
        if (ipv6.Length == 0)
        {
            return await ConnectFamilyAsync(ipv4, port, ct);
        }
        if (ipv4.Length == 0)
        {
            return await ConnectFamilyAsync(ipv6, port, ct);
        }

        using var raceCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        var v6Task = ConnectFamilyAsync(ipv6, port, raceCts.Token);
        var delayTask = Task.Delay(headStart, raceCts.Token);

        await Task.WhenAny(v6Task, delayTask);
        if (ct.IsCancellationRequested)
        {
            await raceCts.CancelAsync();
            ObserveBackgroundTask(delayTask);
            DisposeStreamIfCompleted(v6Task);
            ct.ThrowIfCancellationRequested();
        }
        if (v6Task.IsCompletedSuccessfully)
        {
            await raceCts.CancelAsync();
            ObserveBackgroundTask(delayTask);
            return await v6Task;
        }

        var v4Task = ConnectFamilyAsync(ipv4, port, raceCts.Token);
        var pending = new List<Task<Stream>>(2) { v4Task };
        Exception? lastError = null;

        if (!v6Task.IsCompleted)
        {
            pending.Add(v6Task);
        }
        else if (v6Task.IsFaulted)
        {
            lastError = v6Task.Exception?.GetBaseException();
        }
        else if (v6Task.IsCanceled)
        {
            lastError = new OperationCanceledException(ct);
        }

        ObserveBackgroundTask(delayTask);

        while (pending.Count > 0)
        {
            var finished = await Task.WhenAny(pending);
            pending.Remove(finished);

            if (finished.IsCompletedSuccessfully)
            {
                await raceCts.CancelAsync();
                foreach (var remaining in pending)
                {
                    DisposeStreamIfCompleted(remaining);
                }
                return await finished;
            }

            lastError ??= finished.Exception?.GetBaseException() ?? new OperationCanceledException(ct);
        }

        ct.ThrowIfCancellationRequested();
        ExceptionDispatchInfo.Capture(lastError ?? new SocketException((int)SocketError.NetworkUnreachable)).Throw();
        throw new InvalidOperationException("Unreachable.");
    }

    private static async Task<Stream> ConnectFamilyAsync(IPAddress[] ips, int port, CancellationToken ct)
    {
        var socket = new Socket(ips[0].AddressFamily, SocketType.Stream, ProtocolType.Tcp) { NoDelay = true };
        try
        {
            await socket.ConnectAsync(ips, port, ct);
            return new NetworkStream(socket, ownsSocket: true);
        }
        catch
        {
            socket.Dispose();
            throw;
        }
    }

    private static void DisposeStreamIfCompleted(Task<Stream> task)
    {
        _ = task.ContinueWith(
            static completed =>
            {
                if (completed.IsCompletedSuccessfully)
                {
                    completed.Result.Dispose();
                }
                else
                {
                    _ = completed.Exception;
                }
            },
            TaskScheduler.Default);
    }

    private static void ObserveBackgroundTask(Task task)
    {
        _ = task.ContinueWith(static completed => _ = completed.Exception, TaskScheduler.Default);
    }
}
