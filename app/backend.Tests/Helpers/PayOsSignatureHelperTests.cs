using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using backend.src.Controllers;
using Xunit;

namespace backend.Tests.Helpers;

public sealed class PayOsSignatureHelperTests
{
    private const string Key = "test-checksum-for-payments";
    private const string Webhook = """{"z":"","n":null,"nil":"null","number":125000,"missing":"undefined","flag":true,"A":false,"a":"value"}""";
    private const string Canonical = "A=false&a=value&flag=true&missing=&n=&nil=&number=125000&z=";

    [Fact]
    public void Request_signature_uses_the_exact_field_order_and_invariant_amount_format()
    {
        const string cancel = "https://shop.example/pos?result=cancel";
        const string returns = "https://shop.example/pos?result=return";
        const string description = "Payment 42";
        var compute = Contract<Func<long, string, string, long, string, string, string>>("ComputePaymentRequestSignature");

        var actual = compute(125_000, cancel, description, 42, returns, Key);

        Assert.Equal(Sign($"amount=125000&cancelUrl={cancel}&description={description}&orderCode=42&returnUrl={returns}"), actual);
    }

    [Theory]
    [InlineData("A=", "{\"A\":null}")]
    [InlineData("A=", "{\"A\":\"null\"}")]
    [InlineData("A=", "{\"A\":\"undefined\"}")]
    [InlineData("A=", "{\"A\":\"\"}")]
    [InlineData(Canonical, Webhook)]
    [InlineData("items=[{\"amount\":1200,\"name\":\"Book\"}]&metadata={\"terminal\":1}", "{\"metadata\":{\"terminal\":1},\"items\":[{\"amount\":1200,\"name\":\"Book\"}]}")]
    public void Webhook_digest_matches_independent_canonical_vector(string expected, string json)
    {
        using var document = JsonDocument.Parse(json);
        var compute = Contract<Func<JsonElement, string, string>>("ComputeWebhookDataSignature");
        Assert.Equal(Sign(expected), compute(document.RootElement, Key));
    }

    [Theory]
    [InlineData("exact", true)]
    [InlineData("changed amount", false)]
    [InlineData("missing", false)]
    [InlineData("empty", false)]
    [InlineData("nonhex", false)]
    [InlineData("wrong length", false)]
    public void Webhook_verifier_accepts_exact_signature_and_rejects_each_invalid_variant(string variant, bool accepted)
    {
        var signature = Sign(Canonical);
        using var document = JsonDocument.Parse(variant == "changed amount" ? Webhook.Replace("125000", "125001", StringComparison.Ordinal) : Webhook);
        var candidate = variant switch
        {
            "missing" => null,
            "empty" => "",
            "nonhex" => "z" + signature[1..],
            "wrong length" => signature[..^2],
            _ => signature
        };
        var verify = Contract<Func<JsonElement, string?, string, bool>>("VerifyWebhookSignature");
        Assert.Equal(accepted, verify(document.RootElement, candidate, Key));
    }

    private static string Sign(string canonical) => Convert.ToHexStringLower(HMACSHA256.HashData(Encoding.UTF8.GetBytes(Key), Encoding.UTF8.GetBytes(canonical)));

    private static T Contract<T>(string methodName) where T : Delegate
    {
        var helper = typeof(PaymentsController).Assembly.GetType("backend.src.Helpers.PayOsSignatureHelper");
        Assert.True(helper is not null, "Missing PayOS signature helper at the declared contract type.");
        var method = helper.GetMethod(methodName);
        Assert.True(method is not null, $"Missing PayOS signature method {methodName}.");
        return method.CreateDelegate<T>();
    }

}
