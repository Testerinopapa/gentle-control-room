using System.Diagnostics;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace GentleControlRoom.ChatGPTHost;

// A narrowly scoped adapter for the pinned Beads CLI. The installer enables
// a separate, local-only workspace; no git operations, arbitrary commands,
// transcript capture, Codex invocation or caller-selected paths are exposed.
internal static class ProjectMemoryBridge
{
  private static readonly string[] Fields = { "goal", "constraints", "done", "inProgress", "blocked", "decisions", "nextSteps", "criticalContext" };
  private static string? Str(JsonElement e, string key) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(key, out var p) && p.ValueKind == JsonValueKind.String ? p.GetString() : null;
  private static bool Exact(JsonElement e, params string[] keys) => e.ValueKind == JsonValueKind.Object &&
    e.EnumerateObject().Select(p => p.Name).OrderBy(s => s, StringComparer.Ordinal).SequenceEqual(keys.OrderBy(s => s, StringComparer.Ordinal));
  internal static bool IsRequest(string raw)
  {
    try { using var doc = JsonDocument.Parse(raw); return Str(doc.RootElement, "type") is "project_memory_read" or "project_memory_write"; }
    catch (JsonException) { return false; }
  }

  private static bool ValidMemory(JsonElement m)
  {
    if (!Exact(m, "projectCheckpoint", "capturedAt") || !DateTimeOffset.TryParse(Str(m, "capturedAt"), out _)) return false;
    var c = m.GetProperty("projectCheckpoint");
    if (!Exact(c, Fields.Append("version").ToArray()) || !c.TryGetProperty("version", out var v) || !v.TryGetInt32(out var n) || n != 1) return false;
    var values = Fields.Select(f => Str(c, f)).ToArray();
    return !string.IsNullOrWhiteSpace(values[0]) && values.All(s => s != null && s.Length <= 160 &&
      !s.Contains("Do not perform any new work in this clarification.", StringComparison.Ordinal)) &&
      values.Sum(s => s!.Length) <= 850 && c.GetRawText().Length <= 1150 && m.GetRawText().Length <= 1500;
  }

  private static bool TryRequest(string raw, out string key, out string? memory)
  {
    key = ""; memory = null;
    try
    {
      using var doc = JsonDocument.Parse(raw, new JsonDocumentOptions { MaxDepth = 5 });
      var r = doc.RootElement;
      var type = Str(r, "type");
      var write = type == "project_memory_write";
      if ((!write && type != "project_memory_read") ||
          !Exact(r, write ? new[] { "version", "type", "key", "memory" } : new[] { "version", "type", "key" }) ||
          !r.GetProperty("version").TryGetInt32(out var v) || v != 1 ||
          Str(r, "key") is not string hash || !Regex.IsMatch(hash, @"\A[a-f0-9]{64}\z")) return false;
      key = "gcr-" + hash;
      if (write)
      {
        var m = r.GetProperty("memory");
        if (!ValidMemory(m)) return false;
        memory = m.GetRawText();
      }
      return true;
    }
    catch { return false; }
  }

  internal static bool SelfTest()
  {
    var hash = new string('a', 64);
    var read = JsonSerializer.Serialize(new { version = 1, type = "project_memory_read", key = hash });
    var c = Fields.ToDictionary(k => k, k => (object)(k == "goal" ? "Test project" : ""));
    c["version"] = 1;
    var write = JsonSerializer.Serialize(new { version = 1, type = "project_memory_write", key = hash,
      memory = new { projectCheckpoint = c, capturedAt = "2026-12-13T00:00:00Z" } });
    return TryRequest(read, out var key, out var absent) && key == "gcr-" + hash && absent == null &&
      TryRequest(write, out _, out var value) && value != null &&
      !TryRequest(read.Replace(hash, "../other"), out _, out _) &&
      !TryRequest(write.Replace("Test project", new string('x', 161)), out _, out _) &&
      !TryRequest(read.Replace("}", ",\"path\":\"outside\"}"), out _, out _);
  }

  internal static async Task<object> HandleAsync(string raw)
  {
    if (!TryRequest(raw, out var key, out var memory)) return new { ok = false };
    var root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "GentleControlRoom", "ProjectMemory");
    var exe = Path.Combine(root, "bd.exe");
    if (!File.Exists(exe) || !File.Exists(Path.Combine(root, "enabled-v1.4.0"))) return new { ok = false };
    try
    {
      var start = new ProcessStartInfo { FileName = exe, WorkingDirectory = root, UseShellExecute = false,
        CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true };
      foreach (var name in start.Environment.Keys.Where(k => k.StartsWith("BEADS_", StringComparison.OrdinalIgnoreCase) ||
        k.StartsWith("BD_", StringComparison.OrdinalIgnoreCase) || k.StartsWith("DOLT_", StringComparison.OrdinalIgnoreCase)).ToArray())
        start.Environment.Remove(name);
      start.Environment["BEADS_DIR"] = Path.Combine(root, ".beads");
      foreach (var arg in memory == null ? new[] { "recall", key, "--json" } : new[] { "remember", "--key", key, "--json", "--", memory })
        start.ArgumentList.Add(arg);
      using var process = Process.Start(start);
      if (process == null) return new { ok = false };
      var output = process.StandardOutput.ReadToEndAsync();
      var errors = process.StandardError.ReadToEndAsync();
      using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(8));
      try { await process.WaitForExitAsync(timeout.Token); }
      catch (OperationCanceledException) { try { process.Kill(true); } catch { } return new { ok = false }; }
      var result = await output;
      await errors;
      if (memory != null) return new { ok = process.ExitCode == 0 };
      if (result.Length > 10000) return new { ok = false };
      using var doc = JsonDocument.Parse(result);
      var r = doc.RootElement;
      if (Str(r, "key") != key || !r.TryGetProperty("found", out var found)) return new { ok = false };
      if (found.ValueKind == JsonValueKind.False) return new { ok = true, value = "" };
      if (found.ValueKind != JsonValueKind.True || process.ExitCode != 0 || Str(r, "value") is not string stored || stored.Length > 1500)
        return new { ok = false };
      using var saved = JsonDocument.Parse(stored);
      if (!ValidMemory(saved.RootElement)) return new { ok = false };
      return new { ok = true, value = stored };
    }
    catch { return new { ok = false }; }
  }
}
