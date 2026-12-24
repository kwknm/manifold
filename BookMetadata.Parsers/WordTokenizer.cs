using System.Text.RegularExpressions;

namespace BookMetadata.Parsers;

public static partial class WordTokenizer
{
    // Shared by EPUB and FB2 so that the same text produces the same word count.
    // Letters and numbers start a token; combining marks continue it; internal
    // apostrophes and hyphens join the parts into one token.
    private static readonly Regex TokenRegex = new(
        @"[\p{L}\p{N}][\p{L}\p{N}\p{M}]*(?:['’\-][\p{L}\p{N}\p{M}]+)*",
        RegexOptions.Compiled | RegexOptions.CultureInvariant);

    public static int CountWords(string? text, CancellationToken ct = default)
    {
        if (string.IsNullOrEmpty(text))
        {
            return 0;
        }

        var count = 0;
        var sinceCheck = 0;

        foreach (Match match in TokenRegex.Matches(text))
        {
            if (!match.Success)
            {
                continue;
            }

            count++;

            if (++sinceCheck == 1024)
            {
                sinceCheck = 0;
                ct.ThrowIfCancellationRequested();
            }
        }

        ct.ThrowIfCancellationRequested();
        return count;
    }
}
