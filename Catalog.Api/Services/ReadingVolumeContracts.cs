namespace Catalog.Api.Services;

public interface IReadingVolumeWorker
{
    void Wake();
}

public sealed record ReadyReadingVolume(int WordCount, bool WordCountIsEstimated);
