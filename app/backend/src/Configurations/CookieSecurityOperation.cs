using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.OpenApi;
using Microsoft.OpenApi;

namespace backend.src.Configurations;

internal sealed class CookieSecurityOperation : IOpenApiOperationTransformer
{
    public Task TransformAsync(
        OpenApiOperation operation,
        OpenApiOperationTransformerContext context,
        CancellationToken cancellationToken)
    {
        var metadata = context.Description.ActionDescriptor.EndpointMetadata;
        if (metadata.OfType<IAllowAnonymous>().Any() ||
            (!metadata.OfType<IAuthorizeData>().Any() && !metadata.OfType<DegradedLogoutEndpointAttribute>().Any()))
        {
            operation.Security = [];
            return Task.CompletedTask;
        }

        var requirement = new OpenApiSecurityRequirement
        {
            [new OpenApiSecuritySchemeReference(CookieSecuritySchemeTransformer.CookieAuth, context.Document)] = []
        };
        var method = context.Description.HttpMethod;
        if (method is not null && (HttpMethods.IsPost(method) || HttpMethods.IsPut(method) ||
            HttpMethods.IsPatch(method) || HttpMethods.IsDelete(method)))
        {
            requirement[new OpenApiSecuritySchemeReference(CookieSecuritySchemeTransformer.CsrfToken, context.Document)] = [];
        }

        operation.Security = [requirement];
        return Task.CompletedTask;
    }
}
