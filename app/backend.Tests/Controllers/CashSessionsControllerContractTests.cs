using System.Reflection;
using backend.src.Models;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Routing;
using Xunit;

namespace backend.Tests.Controllers;

public sealed class CashSessionsControllerContractTests
{
    private static readonly Assembly BackendAssembly = typeof(CashSessionModel).Assembly;

    [Fact]
    public void Cash_sessions_controller_exposes_each_specified_rest_entrypoint()
    {
        var controller = BackendAssembly.GetType("backend.src.Controllers.CashSessionsController");
        Assert.NotNull(controller);

        var routes = controller!.GetMethods(BindingFlags.Instance | BindingFlags.Public)
            .Where(method => !method.IsDefined(typeof(NonActionAttribute), inherit: true))
            .SelectMany(method => method.GetCustomAttributes<HttpMethodAttribute>()
                .SelectMany(attribute => attribute.HttpMethods.Select(httpMethod =>
                    $"{httpMethod} {attribute.Template?.Replace(":guid}", "}", StringComparison.Ordinal)}")))
            .ToHashSet(StringComparer.OrdinalIgnoreCase);

        var expectedRoutes = new[]
        {
            "GET current",
            "POST ",
            "GET ",
            "GET {id}",
            "GET {id}/entries",
            "POST {id}/close",
            "POST {id}/adjustments",
            "GET adjustments",
            "POST {id}/adjustments/{adjustmentId}/decision",
            "POST {id}/variance-approval"
        };

        Assert.Equal(expectedRoutes.Order(StringComparer.OrdinalIgnoreCase), routes.Order(StringComparer.OrdinalIgnoreCase));
    }

    [Fact]
    public void Cash_session_contract_types_are_available_for_the_api()
    {
        var contracts = new[]
        {
            "backend.src.Dto.CashSessionDto.OpenCashSessionRequest",
            "backend.src.Dto.CashSessionDto.CloseCashSessionRequest",
            "backend.src.Dto.CashSessionDto.CreateCashAdjustmentRequest",
            "backend.src.Dto.CashSessionDto.CashVarianceApprovalRequest",
            "backend.src.Dto.CashSessionDto.CashAdjustmentDecisionRequest",
            "backend.src.Dto.CashSessionDto.CashSessionSummaryResponse",
            "backend.src.Dto.CashSessionDto.CashSessionDetailResponse"
        };

        foreach (var contract in contracts)
        {
            Assert.NotNull(BackendAssembly.GetType(contract));
        }
    }
}
