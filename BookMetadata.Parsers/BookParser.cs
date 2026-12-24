using ErrorOr;
using Shared;

namespace BookMetadata.Parsers;

public class BookParser(IEnumerable<IBookParser>? parsers = null)
{
    private readonly IList<IBookParser> _parsers = parsers?.ToList() ??
    [
        new EpubParser(),
        new Fb2Parser(),
        new PdfParser()
    ];

    public ErrorOr<BookMetadata> Parse(string fileName, Stream stream)
    {
        ArgumentNullException.ThrowIfNull(fileName);
        ArgumentNullException.ThrowIfNull(stream);

        var parser = _parsers.FirstOrDefault(p => p.CanParse(fileName));
        if (parser is null)
        {
            return Error.NotFound(
                code: "BookMetadata.ParserNotFound",
                description: $"No parser found for file '{fileName}'.");
        }

        return parser.Parse(stream);
    }

    /// <summary>
    /// Parses a file whose format was already validated against its declared MIME type.
    /// Selecting the parser from the validated format keeps the MIME/extension pair as the
    /// single source of truth instead of re-deriving it from the file name here.
    /// </summary>
    public ErrorOr<BookMetadata> Parse(BookFormats.Format format, Stream stream)
    {
        ArgumentNullException.ThrowIfNull(format);
        ArgumentNullException.ThrowIfNull(stream);

        IBookParser? parser = format.Kind switch
        {
            BookFormats.FormatKind.EPUB => _parsers.OfType<EpubParser>().FirstOrDefault(),
            BookFormats.FormatKind.FB2 => _parsers.OfType<Fb2Parser>().FirstOrDefault(),
            BookFormats.FormatKind.PDF => _parsers.OfType<PdfParser>().FirstOrDefault(),
            _ => null
        };

        if (parser is null)
        {
            return Error.NotFound(
                code: "BookMetadata.ParserNotFound",
                description: $"No parser registered for format '{format.ContentType}'.");
        }

        return parser.Parse(stream);
    }

    public ErrorOr<BookReadingStats> CountReadingStats(BookFormats.Format format, Stream stream,
        CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(format);
        ArgumentNullException.ThrowIfNull(stream);

        ErrorOr<BookReadingStats> result = format.Kind switch
        {
            BookFormats.FormatKind.EPUB => Find<EpubParser>() is { } epub
                ? epub.CountReadingStats(stream, ct)
                : ParserNotFound(format),
            BookFormats.FormatKind.FB2 => Find<Fb2Parser>() is { } fb2
                ? fb2.CountReadingStats(stream, ct)
                : ParserNotFound(format),
            BookFormats.FormatKind.PDF => Find<PdfParser>() is { } pdf
                ? pdf.CountReadingStats(stream, ct)
                : ParserNotFound(format),
            _ => ParserNotFound(format)
        };

        return result;

        T? Find<T>() where T : class, IBookParser => _parsers.OfType<T>().FirstOrDefault();

        static ErrorOr<BookReadingStats> ParserNotFound(BookFormats.Format format)
            => Error.NotFound(
                code: "BookMetadata.ParserNotFound",
                description: $"No parser registered for format '{format.ContentType}'.");
    }
}
