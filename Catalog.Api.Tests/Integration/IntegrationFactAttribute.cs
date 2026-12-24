namespace Catalog.Api.Tests.Integration;

public sealed class IntegrationFactAttribute : FactAttribute
{
    public IntegrationFactAttribute()
    {
        if (string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("CATALOG_TEST_CONNECTION_STRING")))
        {
            Skip = "Set CATALOG_TEST_CONNECTION_STRING to run integration tests";
        }
    }
}

public sealed class IntegrationTheoryAttribute : TheoryAttribute
{
    public IntegrationTheoryAttribute()
    {
        if (string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("CATALOG_TEST_CONNECTION_STRING")))
        {
            Skip = "Set CATALOG_TEST_CONNECTION_STRING to run integration tests";
        }
    }
}
