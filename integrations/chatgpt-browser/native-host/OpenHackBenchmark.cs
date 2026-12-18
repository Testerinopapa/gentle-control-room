using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace GentleControlRoom.ChatGPTHost;

// Explicit phases of a pinned, source-only synthetic OpenHack run. The browser
// cannot supply a target, source, executable, prompt or URL.
internal static class OpenHackBenchmark
{
    private const string Target = "policy-fixture", Run = "gcr-extension-01";
    private const string RouterHash = "80909C3B68D1409212F8B7DD4A2019641FEBAF72228369DF9F436E5511C58AC8";
    private const string SourceHash = "DEC3E0FCD80603A1C5317210F83772108CB541613082F8619814A354AEF2F50B";
    private const string Expert = "broken-access-control";
    private static string Root => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "GentleControlRoom", "OpenHackBenchmark", "OpenHack");
    private static string RunPath => Path.Combine(Root, "runs", Target, Run);
    private static string Python => Path.Combine(Root, ".venv", "Scripts", "python.exe");
    private static string P(params string[] parts) => Path.Combine(new[] { RunPath }.Concat(parts).ToArray());
    private static string Sha(byte[] bytes) => Convert.ToHexString(SHA256.HashData(bytes));
    private static string ReadBounded(string path, int limit = 200000)
    {
        if (new FileInfo(path).Length > limit) throw new IOException("Oversized benchmark artifact");
        return File.ReadAllText(path, Encoding.UTF8).Replace("\r\n", "\n");
    }
    private static bool Pinned(string path, string hash) =>
        Sha(Encoding.UTF8.GetBytes(ReadBounded(path))) == hash;
    private static bool ExactRequest(JsonElement root, out string phase)
    {
        phase = "";
        if (root.ValueKind != JsonValueKind.Object || root.EnumerateObject().Count() != 4 ||
            !root.TryGetProperty("type", out var type) || type.ValueKind != JsonValueKind.String || type.GetString() != "openhack_benchmark" ||
            !root.TryGetProperty("version", out var v) || v.ValueKind != JsonValueKind.Number || !v.TryGetInt32(out var version) || version != 1 ||
            !root.TryGetProperty("approved", out var a) || a.ValueKind != JsonValueKind.True ||
            !root.TryGetProperty("phase", out var p) || p.ValueKind != JsonValueKind.String) return false;
        phase = p.GetString()!;
        return phase is "router" or "experts" or "triage";
    }
    internal static bool IsRequest(string raw)
    {
        try { using var d = JsonDocument.Parse(raw); return d.RootElement.TryGetProperty("type", out var t) && t.ValueKind == JsonValueKind.String && t.GetString() == "openhack_benchmark"; }
        catch { return false; }
    }
    internal static bool SelfTest()
    {
        using var good = JsonDocument.Parse("""{"type":"openhack_benchmark","version":1,"approved":true,"phase":"router"}""");
        using var bad = JsonDocument.Parse("""{"type":"openhack_benchmark","version":1,"approved":true,"phase":"router","url":"https://example.invalid"}""");
        using var denied = JsonDocument.Parse("""{"type":"openhack_benchmark","version":1,"approved":false,"phase":"experts"}""");
        return ExactRequest(good.RootElement, out var phase) && phase == "router" &&
            !ExactRequest(bad.RootElement, out _) && !ExactRequest(denied.RootElement, out _);
    }
    private static async Task<bool> Cli(params string[] args)
    {
        var start = new ProcessStartInfo(Python) { WorkingDirectory = Root, UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardOutput = true, RedirectStandardError = true };
        start.Environment["OPENHACK_ROOT"] = Root;
        start.ArgumentList.Add("-m"); start.ArgumentList.Add("openhack");
        start.ArgumentList.Add(args[0]); start.ArgumentList.Add(Target); start.ArgumentList.Add(Run);
        foreach (var arg in args.Skip(1)) start.ArgumentList.Add(arg);
        using var process = Process.Start(start)!;
        process.BeginOutputReadLine(); process.BeginErrorReadLine();
        using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(45));
        try { await process.WaitForExitAsync(deadline.Token); return process.ExitCode == 0; }
        catch (OperationCanceledException) { if (!process.HasExited) process.Kill(true); return false; }
    }
    private static string[] Ids(string directory, string pattern, string regex) =>
        Directory.GetFiles(directory, pattern).Select(Path.GetFileNameWithoutExtension)
            .Select(id => id ?? "").Where(id => Regex.IsMatch(id, regex)).OrderBy(id => id).ToArray();
    private static string[] Backlog() => Ids(P("scenarios", "backlog"), "S*.json", @"\AS[0-9]{3,6}\z");
    private static string[] Finished() => Ids(P("scenarios", "finished"), "S*.json", @"\AS[0-9]{3,6}\z");
    private static string[] Candidates() => Ids(P("finding-candidates"), "S*-F*.json", @"\AS[0-9]{3,6}-F[0-9]{3,6}\z");
    private static string[] Triaged() => Ids(P("finding-triage", "decisions"), "S*-F*.json", @"\AS[0-9]{3,6}-F[0-9]{3,6}\z");
    private static bool Routed => File.Exists(P("scenarios", "index.jsonl")) && File.Exists(P("scenarios", "coverage-decisions.json"));
    private static async Task<object> Summary(string status, string phase)
    {
        var scenarios = Backlog(); var finished = Finished();
        var candidates = Candidates(); var triaged = Triaged();
        var nextPhase = !Routed ? "router" : scenarios.Except(finished).Any() ? "experts" :
            candidates.Except(triaged).Any() ? "triage" : "none";
        var validated = status != "failed" && Routed && scenarios.Length > 0 && nextPhase == "none" && await Cli("validate-run");
        return new { status = status == "failed" ? "failed" : validated ? "completed" : "partial", phase, nextPhase,
            scope = "isolated-source-benchmark", expert = Expert, routingUnits = 1, scenarios = scenarios.Length,
            reviewed = finished.Length, candidates = candidates.Length, triaged = triaged.Length,
            findings = validated ? Directory.GetFiles(P("findings"), "*.md").Length : 0, validated };
    }
    private static async Task<JsonDocument?> Model(string instruction, string prompt)
    {
        var result = JsonSerializer.SerializeToElement(await CodexBridge.RunReadOnlyAsync(
            "Review only the fictional, source-only benchmark data supplied below. Do not use tools, access other files, websites, networks, credentials or unrelated projects. Return JSON only. " + instruction, prompt));
        if (!result.TryGetProperty("ok", out var ok) || ok.ValueKind != JsonValueKind.True ||
            !result.TryGetProperty("output", out var output) || output.ValueKind != JsonValueKind.String) return null;
        try { return JsonDocument.Parse(output.GetString()!); } catch (JsonException) { return null; }
    }
    private static bool ValidRouter(JsonElement result)
    {
        if (result.ValueKind != JsonValueKind.Object || !result.TryGetProperty("scenarios", out var scenarios) ||
            scenarios.ValueKind != JsonValueKind.Array || scenarios.GetArrayLength() > 3 ||
            !result.TryGetProperty("coverage_decisions", out var coverage) || coverage.ValueKind != JsonValueKind.Array) return false;
        var ids = new HashSet<string>();
        foreach (var row in scenarios.EnumerateArray())
        {
            if (row.ValueKind != JsonValueKind.Object || !row.TryGetProperty("id", out var id) || id.ValueKind != JsonValueKind.String ||
                !Regex.IsMatch(id.GetString()!, @"\AS[0-9]{3,6}\z") || !ids.Add(id.GetString()!) ||
                !row.TryGetProperty("expert", out var e) || e.ValueKind != JsonValueKind.String || e.GetString() != Expert ||
                !row.TryGetProperty("target_path", out var path) || path.ValueKind != JsonValueKind.String || path.GetString() != "policy.js") return false;
        }
        return true; // Upstream recorder validates routing coverage and schema.
    }
    internal static async Task<object> RunAsync(string raw)
    {
        try
        {
            using var request = JsonDocument.Parse(raw);
            if (!ExactRequest(request.RootElement, out var phase)) return new { status = "failed" };
            if (!File.Exists(Python) || !File.Exists(P("scenarios", "scenario-router-prompt.md"))) return new { status = "unavailable" };
            if (!Pinned(P("scenarios", "scenario-router-prompt.md"), RouterHash) ||
                !Pinned(P("sourcecode", "policy.js"), SourceHash)) return new { status = "failed" };
            Directory.CreateDirectory(P("results-pending"));
            if (phase == "router")
            {
                if (Routed) return await Summary("partial", phase);
                using var model = await Model("Route only the selected broken-access-control expert and policy.js. Do not invent findings.", ReadBounded(P("scenarios", "scenario-router-prompt.md")));
                if (model is null || !ValidRouter(model.RootElement)) return await Summary("failed", phase);
                var result = P("results-pending", "router-result.json");
                File.WriteAllText(result, model.RootElement.GetRawText());
                return await Summary(await Cli("record-scenario-backlog", result) ? "partial" : "failed", phase);
            }
            if (!Routed || Backlog().Length == 0) return await Summary("failed", phase);
            var source = ReadBounded(P("sourcecode", "policy.js"));
            if (phase == "experts")
            {
                foreach (var id in Backlog().Except(Finished()).Take(3))
                {
                    if (!await Cli("render-scenario-prompt", id)) return await Summary("failed", phase);
                    var path = P("scenarios", "backlog", id + ".md");
                    var instruction = $"Review one scenario only. scenario_id={id}; subagent_id={Guid.NewGuid():N}; scenario_prompt_sha256={Sha(File.ReadAllBytes(path)).ToLowerInvariant()}. Use policy.js as the only reviewed file; no deployment claims.";
                    using var model = await Model(instruction, ReadBounded(path) + "\n\n## Exact source: policy.js\n" + source);
                    if (model is null) return await Summary("failed", phase);
                    var result = P("results-pending", id + ".json");
                    File.WriteAllText(result, model.RootElement.GetRawText());
                    if (!await Cli("record-scenario-result", id, result)) return await Summary("failed", phase);
                }
            }
            else
            {
                if (Backlog().Except(Finished()).Any()) return await Summary("failed", phase);
                foreach (var id in Candidates().Except(Triaged()).Take(3))
                {
                    if (!await Cli("render-finding-triage-prompt", id)) return await Summary("failed", phase);
                    var path = P("finding-triage", "prompts", id + ".md");
                    var instruction = $"Independently triage only candidate {id}; triage_prompt_sha256={Sha(File.ReadAllBytes(path)).ToLowerInvariant()}. Use policy.js as the only reviewed file. This is not a deployed service.";
                    using var model = await Model(instruction, ReadBounded(path) + "\n\n## Exact source: policy.js\n" + source);
                    if (model is null) return await Summary("failed", phase);
                    var result = P("results-pending", id + ".json");
                    File.WriteAllText(result, model.RootElement.GetRawText());
                    if (!await Cli("record-finding-triage", id, result)) return await Summary("failed", phase);
                }
            }
            return await Summary("partial", phase);
        }
        catch { return new { status = "failed" }; }
    }
}
