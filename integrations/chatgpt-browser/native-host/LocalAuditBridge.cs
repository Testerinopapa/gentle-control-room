using System.Diagnostics;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace GentleControlRoom.ChatGPTHost;

internal static class LocalAuditBridge
{
    // Only the digest of the approved HTTPS origin crosses this boundary.
    // Neither the extension nor a supplied document can select an executable.
    internal static object? Handle(string json)
    {
        using var document = JsonDocument.Parse(json);
        var root = document.RootElement;
        if (root.ValueKind != JsonValueKind.Object || !root.TryGetProperty("type", out var type)
            || type.ValueKind != JsonValueKind.String || type.GetString() != "local_security_review") return null;
        if (!root.TryGetProperty("approved", out var approved) || approved.ValueKind != JsonValueKind.True
            || !root.TryGetProperty("version", out var version) || version.ValueKind != JsonValueKind.Number
            || !version.TryGetInt32(out var v) || v != 1
            || !root.TryGetProperty("originKey", out var key) || key.ValueKind != JsonValueKind.String
            || !Regex.IsMatch(key.GetString()!, @"\A[a-f0-9]{64}\z")) return new { status = "failed" };

        var home = Environment.GetEnvironmentVariable("GCR_LOCAL_AUDIT");
        var node = Environment.GetEnvironmentVariable("GCR_AUDIT_NODE");
        if (!Path.IsPathFullyQualified(home ?? "") || !Path.IsPathFullyQualified(node ?? "")
            || !File.Exists(node) || !File.Exists(Path.Combine(home!, "review.cjs")))
            return new { status = "unavailable" };
        var start = new ProcessStartInfo(node!)
        {
            WorkingDirectory = home!, CreateNoWindow = true, UseShellExecute = false,
            RedirectStandardOutput = true, RedirectStandardError = true,
            ArgumentList = { "--max-old-space-size=192", "review.cjs", key.GetString()! }
        };
        try
        {
            using var child = Process.Start(start)!;
            child.BeginErrorReadLine();
            var output = child.StandardOutput.ReadToEndAsync();
            if (!child.WaitForExit(680000))
            {
                child.Kill(true);
                return new { status = "timeout" };
            }
            if (child.ExitCode == 0 && output.Wait(1000) && output.Result.Length <= 64000)
                return JsonSerializer.Deserialize<JsonElement>(output.Result);
        }
        catch (Exception e) when (e is IOException or InvalidOperationException or JsonException or System.ComponentModel.Win32Exception or AggregateException) { }
        return new { status = "failed" };
    }
}
