using System.Text.Json;

namespace GentleControlRoom.ChatGPTHost;

internal static class ActiveTabAuditBridge
{
  private static readonly string[] Metrics = ["titleLength","descriptionLength","languagePresent","h1","h2","h3","links","images","imagesMissingAlt","buttons","buttonsWithoutObviousName","fields","fieldsWithoutObviousLabel","viewportWidth","viewportHeight","documentWidth","navigationTimingAvailable","domContentLoadedMs","loadMs"];
  internal static bool IsRequest(string raw)
  {
    try { using var d = JsonDocument.Parse(raw); return d.RootElement.ValueKind == JsonValueKind.Object && d.RootElement.TryGetProperty("type", out var t) && t.ValueKind == JsonValueKind.String && t.GetString() == "active_tab_audit"; }
    catch (JsonException) { return false; }
  }
  internal static bool TryValidate(string raw, out string evidence)
  {
    evidence = "";
    try
    {
      using var d = JsonDocument.Parse(raw);
      var r = d.RootElement;
      if (!IsRequest(raw) || !r.TryGetProperty("version", out var v) || v.ValueKind != JsonValueKind.Number || !v.TryGetInt32(out var version) || version != 1 ||
          !r.TryGetProperty("approved", out var a) || a.ValueKind != JsonValueKind.True ||
          !r.TryGetProperty("evidence", out var e) || e.ValueKind != JsonValueKind.Object || e.EnumerateObject().Count() != 2 ||
          !e.TryGetProperty("url", out var u) || u.ValueKind != JsonValueKind.String || u.GetString() is not string url || url.Length > 2048 ||
          !Uri.TryCreate(url, UriKind.Absolute, out var uri) || uri.Scheme != "https" || uri.HostNameType != UriHostNameType.Dns || uri.IsLoopback ||
          !uri.IdnHost.Contains('.') || !uri.IsDefaultPort || uri.UserInfo.Length != 0 || uri.Query.Length != 0 || uri.Fragment.Length != 0 ||
          uri.IdnHost.EndsWith(".local", StringComparison.OrdinalIgnoreCase) || uri.IdnHost.EndsWith(".internal", StringComparison.OrdinalIgnoreCase) || uri.IdnHost.EndsWith(".localhost", StringComparison.OrdinalIgnoreCase) ||
          !e.TryGetProperty("metrics", out var m) || m.ValueKind != JsonValueKind.Object || m.EnumerateObject().Count() != Metrics.Length) return false;
      foreach (var key in Metrics)
        if (!m.TryGetProperty(key, out var n) || n.ValueKind != JsonValueKind.Number || !n.TryGetInt32(out var count) || count < 0 || count > 1000000) return false;
      // URL is only needed for the local report. Codex receives numeric metrics alone.
      evidence = m.GetRawText();
      return true;
    }
    catch (JsonException) { return false; }
    catch (UriFormatException) { return false; }
  }
  internal static bool SelfTest()
  {
    var metrics = Metrics.ToDictionary(key => key, _ => 1);
    var raw = JsonSerializer.Serialize(new { version = 1, type = "active_tab_audit", approved = true, evidence = new { url = "https://example.com/", metrics } });
    if (!TryValidate(raw, out var evidence) || evidence.Contains("example.com", StringComparison.Ordinal) ||
        TryValidate(raw.Replace("\"approved\":true", "\"approved\":false", StringComparison.Ordinal), out _) ||
        TryValidate(raw.Replace("https://example.com/", "https://example.com/?secret=1", StringComparison.Ordinal), out _)) return false;
    metrics["privateText"] = 1;
    return !TryValidate(JsonSerializer.Serialize(new { version = 1, type = "active_tab_audit", approved = true, evidence = new { url = "https://example.com/", metrics } }), out _);
  }

  internal static Task<object> AnalyzeAsync(string raw)
  {
    if (!TryValidate(raw, out var evidence)) return Task.FromResult<object>(new { ok = false, error = "Invalid approved structural metrics.", errorCode = "invalid-evidence" });
    const string instruction = """
      Analyze only the numeric structural metrics supplied below from one user-approved public page.
      Do not browse, call tools, execute commands, access files, or interact with the website.
      Return only JSON: {"status":"partial","summary":"...","observations":[{"category":"...","finding":"...","evidence":"...","recommendation":"..."}]}.
      At most 12 observations. Ground each in exact supplied metrics; distinguish heuristics from confirmed defects.
      Missing alt attributes are not a full accessibility audit; obvious labels are heuristic. Do not infer contrast,
      broken links, SEO rankings, network failures, core web vitals, visual appearance, or functional behavior.
      Navigation timing is one browser observation and zero can mean unavailable. No scores, screenshots, or claims of complete coverage.
      """;
    return CodexBridge.RunReadOnlyAsync(instruction, evidence);
  }
}
