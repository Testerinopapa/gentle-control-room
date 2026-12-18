using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace GentleControlRoom.ChatGPTHost;

// One isolated synthetic OpenHack router pilot, not a public scanner or a
// general prompt endpoint. Only the exact previously reviewed router input
// can reach the existing signed-in Codex bridge.
internal static class OpenHackPilot
{
  private const int PromptBytes = 30591;
  private const string PromptSha256 = "0D753AC406D672F0EAA111CDFC2C47A2982B9836E0DC5E575A65A9ACA8FEA763";
  private const string Instruction = """
    Route only the supplied isolated synthetic benchmark recon evidence.
    Use only the included data, do not access tools, files, websites, networks,
    credentials or unrelated projects. Do not invent routing units or findings.
    Use only the selected broken-access-control expert. Return the OpenHack
    router JSON object, with no surrounding prose or Markdown.
    """;

  internal static bool ValidPrompt(byte[] bytes) =>
    bytes.Length == PromptBytes &&
    Convert.ToHexString(SHA256.HashData(bytes)) == PromptSha256;

  internal static bool SelfTest() =>
    !ValidPrompt(Array.Empty<byte>()) &&
    !ValidPrompt(new byte[PromptBytes]) &&
    !ValidPrompt(new byte[PromptBytes + 1]);

  internal static async Task<int> RunAsync(string promptPath)
  {
    try
    {
      using var stream = File.OpenRead(promptPath);
      if (stream.Length != PromptBytes)
        return Fail("This is not the reviewed isolated OpenHack pilot prompt.");
      var bytes = new byte[PromptBytes];
      stream.ReadExactly(bytes);
      if (stream.ReadByte() != -1 || !ValidPrompt(bytes))
        return Fail("This is not the reviewed isolated OpenHack pilot prompt.");

      var result = JsonSerializer.SerializeToElement(await CodexBridge.RunReadOnlyAsync(
        Instruction, Encoding.UTF8.GetString(bytes)));
      if (!result.TryGetProperty("ok", out var ok) || ok.ValueKind != JsonValueKind.True)
        return Fail("Existing Codex bridge failed; no router result was recorded.");
      if (!result.TryGetProperty("output", out var output) || output.ValueKind != JsonValueKind.String)
        return Fail("Codex returned no router result.");
      using var parsed = JsonDocument.Parse(output.GetString()!);
      if (parsed.RootElement.ValueKind != JsonValueKind.Object ||
          !parsed.RootElement.TryGetProperty("scenarios", out var scenarios) ||
          scenarios.ValueKind != JsonValueKind.Array ||
          !parsed.RootElement.TryGetProperty("coverage_decisions", out var decisions) ||
          decisions.ValueKind != JsonValueKind.Array)
        return Fail("Codex returned invalid router JSON.");
      // Upstream record-scenario-backlog performs the authoritative validation.
      Console.WriteLine(parsed.RootElement.GetRawText());
      return 0;
    }
    catch
    {
      return Fail("Unable to read the reviewed pilot prompt or parse the Codex result.");
    }
  }

  private static int Fail(string message)
  {
    Console.Error.WriteLine(message);
    return 1;
  }
}
