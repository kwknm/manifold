namespace Catalog.Api.Options;

public sealed class ReadingVolumeOptions
{
    public const string SectionName = "ReadingVolume";

    public int TimeoutSeconds { get; set; } = 120;
    public int MaxConcurrent { get; set; } = 1;
}
