using System.Text.Json;
using GatewayService.Middleware;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging;
using Moq;

namespace Gateway.UnitTests;

public class GatewayRoutingAndMiddlewareTests
{
    private static string FindYarpJsonPath()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir != null)
        {
            var candidate = Path.Combine(dir.FullName, "yarp.json");
            if (File.Exists(candidate)) return candidate;
            var gatewayCandidate = Path.Combine(dir.FullName, "services", "GatewayService", "yarp.json");
            if (File.Exists(gatewayCandidate)) return gatewayCandidate;
            dir = dir.Parent;
        }
        throw new FileNotFoundException("Could not locate yarp.json");
    }

    [Fact]
    public void YarpConfig_ContainsAllDocumentedServiceRoutesAndClusters()
    {
        var json = File.ReadAllText(FindYarpJsonPath());
        using var doc = JsonDocument.Parse(json);
        var reverseProxy = doc.RootElement.GetProperty("ReverseProxy");
        var routes = reverseProxy.GetProperty("Routes");
        var clusters = reverseProxy.GetProperty("Clusters");

        string[] expectedRoutes =
        [
            "identity-route",
            "community-route",
            "community-hub-route",
            "notification-route",
            "notification-hub-route",
            "crawler-route",
            "quality-route"
        ];

        foreach (var route in expectedRoutes)
        {
            Assert.True(routes.TryGetProperty(route, out _), $"Missing route '{route}' in yarp.json");
        }

        string[] expectedClusters =
        [
            "identity-cluster",
            "community-cluster",
            "notification-cluster",
            "crawler-cluster",
            "quality-cluster"
        ];

        foreach (var cluster in expectedClusters)
        {
            Assert.True(clusters.TryGetProperty(cluster, out _), $"Missing cluster '{cluster}' in yarp.json");
        }

        Assert.Equal("crawler-rate-limit", routes.GetProperty("crawler-route").GetProperty("RateLimiterPolicy").GetString());
    }

    [Theory]
    [InlineData("/health")]
    [InlineData("/swagger/index.html")]
    public async Task RequestLoggingMiddleware_SkipsHealthAndSwaggerPaths(string path)
    {
        var loggerMock = new Mock<ILogger<RequestLoggingMiddleware>>();
        var called = false;
        var middleware = new RequestLoggingMiddleware(_ =>
        {
            called = true;
            return Task.CompletedTask;
        }, loggerMock.Object);

        var context = new DefaultHttpContext();
        context.Request.Path = path;

        await middleware.InvokeAsync(context);

        Assert.True(called);
        loggerMock.VerifyNoOtherCalls();
    }

    [Theory]
    [InlineData(200, LogLevel.Information)]
    [InlineData(429, LogLevel.Warning)]
    [InlineData(502, LogLevel.Error)]
    public async Task RequestLoggingMiddleware_LogsExpectedLevelByStatusCode(int statusCode, LogLevel expectedLevel)
    {
        var loggerMock = new Mock<ILogger<RequestLoggingMiddleware>>();
        var middleware = new RequestLoggingMiddleware(ctx =>
        {
            ctx.Response.StatusCode = statusCode;
            return Task.CompletedTask;
        }, loggerMock.Object);

        var context = new DefaultHttpContext();
        context.Request.Method = "GET";
        context.Request.Path = "/identity/api/v1/auth/me";

        await middleware.InvokeAsync(context);

        loggerMock.Verify(
            l => l.Log(
                expectedLevel,
                It.IsAny<EventId>(),
                It.IsAny<It.IsAnyType>(),
                It.IsAny<Exception?>(),
                It.IsAny<Func<It.IsAnyType, Exception?, string>>()),
            Times.Once);
    }

    [Fact]
    public async Task RequestLoggingMiddleware_WhenNextThrows_LogsErrorAndRethrows()
    {
        var loggerMock = new Mock<ILogger<RequestLoggingMiddleware>>();
        var middleware = new RequestLoggingMiddleware(_ => throw new InvalidOperationException("Boom"), loggerMock.Object);

        var context = new DefaultHttpContext();
        context.Request.Method = "POST";
        context.Request.Path = "/community/api/v1/posts";

        await Assert.ThrowsAsync<InvalidOperationException>(() => middleware.InvokeAsync(context));

        loggerMock.Verify(
            l => l.Log(
                LogLevel.Error,
                It.IsAny<EventId>(),
                It.IsAny<It.IsAnyType>(),
                It.IsAny<InvalidOperationException>(),
                It.IsAny<Func<It.IsAnyType, Exception?, string>>()),
            Times.Once);
    }
}
