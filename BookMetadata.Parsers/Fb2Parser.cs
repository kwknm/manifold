using System.IO.Compression;
using System.Text;
using System.Xml;
using System.Xml.Linq;
using ErrorOr;
using Shared;

namespace BookMetadata.Parsers;

public class Fb2Parser : IBookParser
{
    static Fb2Parser()
    {
        Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
    }

    public bool CanParse(string fileName)
        => fileName.EndsWith(".fb2", StringComparison.OrdinalIgnoreCase) ||
           fileName.EndsWith(".fb2.zip", StringComparison.OrdinalIgnoreCase);

    public ErrorOr<BookMetadata> Parse(Stream stream)
    {
        if (stream.CanSeek)
        {
            stream.Position = 0;
        }

        try
        {
            return IsZip(stream) ? ParseZip(stream, CancellationToken.None) : ParseXml(stream, CancellationToken.None);
        }
        catch (OperationCanceledException)
        {
            throw;
        }
        catch (Exception ex)
        {
            return Error.Failure(
                code: "BookMetadata.Fb2ParseFailed",
                description: $"Failed to parse FB2 metadata: {ex.Message}");
        }
    }

    public ErrorOr<BookReadingStats> CountReadingStats(Stream stream, CancellationToken ct = default)
    {
        if (stream.CanSeek)
        {
            stream.Position = 0;
        }

        try
        {
            ct.ThrowIfCancellationRequested();
            return IsZip(stream)
                ? CountZip(stream, ct)
                : CountXml(stream, ct);
        }
        catch (OperationCanceledException)
        {
            throw;
        }
        catch (Exception ex)
        {
            return Error.Failure(
                code: "BookMetadata.Fb2ParseFailed",
                description: $"Failed to parse FB2 metadata: {ex.Message}");
        }
    }

    private static bool IsZip(Stream stream)
    {
        var position = stream.Position;
        try
        {
            var header = new byte[4];
            return stream.Read(header, 0, header.Length) == header.Length
                && header[0] == 'P'
                && header[1] == 'K'
                && header[2] is 3 or 5;
        }
        finally
        {
            stream.Position = position;
        }
    }

    private static ErrorOr<BookMetadata> ParseZip(Stream stream, CancellationToken ct)
    {
        var entryResult = OpenZipEntry(stream, out var archive, out var entry);

        using (archive)
        {
            if (entryResult is { IsError: true })
            {
                return entryResult.Errors;
            }

            using var entryStream = entry!.Open();
            using var limited = new LimitedReadStream(entryStream, UploadLimits.MaxExpandedArchiveBytes);

            return ParseXml(limited, ct);
        }
    }

    private static ErrorOr<BookReadingStats> CountZip(Stream stream, CancellationToken ct)
    {
        var entryResult = OpenZipEntry(stream, out var archive, out var entry);

        using (archive)
        {
            if (entryResult is { IsError: true })
            {
                return entryResult.Errors;
            }

            using var entryStream = entry!.Open();
            using var limited = new LimitedReadStream(entryStream, UploadLimits.MaxExpandedArchiveBytes);

            return CountXml(limited, ct);
        }
    }

    private static ErrorOr<Success> OpenZipEntry(Stream stream, out ZipArchive archive, out ZipArchiveEntry? entry)
    {
        archive = new ZipArchive(stream, ZipArchiveMode.Read, leaveOpen: true);
        entry = null;

        if (archive.Entries.Count > UploadLimits.MaxArchiveEntries)
        {
            return Error.Validation(
                code: "BookMetadata.ArchiveTooManyEntries",
                description: $"Archive contains more than {UploadLimits.MaxArchiveEntries} entries.");
        }

        entry = archive.Entries.FirstOrDefault(e =>
            e.FullName.EndsWith(".fb2", StringComparison.OrdinalIgnoreCase));

        if (entry is null)
        {
            return Error.NotFound(
                code: "BookMetadata.Fb2EntryNotFound",
                description: "No .fb2 entry found in archive.");
        }

        // The declared entry length is a header value and cannot be trusted: a small archive
        // can expand into gigabytes. The stream is therefore capped while reading.
        if (entry.Length > UploadLimits.MaxExpandedArchiveBytes)
        {
            return Error.Validation(
                code: "BookMetadata.ArchiveEntryTooLarge",
                description: $"Archive entry exceeds {UploadLimits.MaxExpandedArchiveBytes} bytes.");
        }

        return Result.Success;
    }

    private static ErrorOr<BookReadingStats> CountXml(Stream stream, CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        var doc = LoadXml(stream, ct);
        return new BookReadingStats(CountBodyWords(doc.Root, ct), false);
    }

    private static ErrorOr<BookMetadata> ParseXml(Stream stream, CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        var result = new BookMetadata();
        var doc = LoadXml(stream, ct);
        var root = doc.Root;
        var ns = root?.GetDefaultNamespace() ?? XNamespace.None;
        result.WordCount = CountBodyWords(root, ct);
        result.WordCountIsEstimated = false;

        var description = root?.Element(ns + "description");
        var titleInfo = description?.Element(ns + "title-info");

        if (titleInfo is not null)
        {
            result.Title = titleInfo.Element(ns + "book-title")?.Value ?? string.Empty;

            foreach (var authorElement in titleInfo.Elements(ns + "author"))
            {
                var first = authorElement.Element(ns + "first-name")?.Value ?? string.Empty;
                var last = authorElement.Element(ns + "last-name")?.Value ?? string.Empty;
                var full = string.Join(" ", new[] { first, last }.Where(s => !string.IsNullOrWhiteSpace(s)));
                if (!string.IsNullOrWhiteSpace(full)) result.Authors.Add(full);
            }
        }

        result.Isbn = description?.Element(ns + "publish-info")?.Element(ns + "isbn")?.Value ?? string.Empty;

        SetCover(result, root, ns, titleInfo);

        return result;
    }

    private static XDocument LoadXml(Stream stream, CancellationToken ct)
    {
        using var reader = XmlReader.Create(stream, new XmlReaderSettings
        {
            DtdProcessing = DtdProcessing.Prohibit,
            IgnoreComments = true
        });
        var readerWithCancellation = new CancellableXmlReader(reader, ct);
        return XDocument.Load(readerWithCancellation, LoadOptions.None);
    }

    private static int CountBodyWords(XElement? root, CancellationToken ct)
    {
        if (root is null)
        {
            return 0;
        }

        var builder = new StringBuilder();

        foreach (var body in root.Elements().Where(e => e.Name.LocalName == "body"))
        {
            ct.ThrowIfCancellationRequested();

            foreach (var node in body.DescendantNodes())
            {
                if (node is not XText text || string.IsNullOrWhiteSpace(text.Value))
                {
                    continue;
                }

                if (builder.Length > 0)
                {
                    builder.Append(' ');
                }

                builder.Append(text.Value);
            }
        }

        return WordTokenizer.CountWords(builder.ToString(), ct);
    }

    /// <summary>
    /// Wraps the XML reader so a large FB2 document can be aborted between reads.
    /// </summary>
    private sealed class CancellableXmlReader(XmlReader inner, CancellationToken ct) : XmlReader
    {
        public override bool Read()
        {
            ct.ThrowIfCancellationRequested();
            return inner.Read();
        }

        public override int ReadContentAsBase64(byte[] buffer, int index, int count) => inner.ReadContentAsBase64(buffer, index, count);
        public override int ReadElementContentAsBase64(byte[] buffer, int index, int count) => inner.ReadElementContentAsBase64(buffer, index, count);
        public override int ReadContentAsBinHex(byte[] buffer, int index, int count) => inner.ReadContentAsBinHex(buffer, index, count);
        public override int ReadElementContentAsBinHex(byte[] buffer, int index, int count) => inner.ReadElementContentAsBinHex(buffer, index, count);
        public override bool CanResolveEntity => inner.CanResolveEntity;
        public override int AttributeCount => inner.AttributeCount;
        public override string BaseURI => inner.BaseURI;
        public override int Depth => inner.Depth;
        public override bool EOF => inner.EOF;
        public override bool IsEmptyElement => inner.IsEmptyElement;
        public override bool IsDefault => inner.IsDefault;
        public override string LocalName => inner.LocalName;
        public override string Name => inner.Name;
        public override string NamespaceURI => inner.NamespaceURI;
        public override XmlNameTable NameTable => inner.NameTable;
        public override XmlNodeType NodeType => inner.NodeType;
        public override string Prefix => inner.Prefix;
        public override char QuoteChar => inner.QuoteChar;
        public override ReadState ReadState => inner.ReadState;
        public override XmlReaderSettings Settings => inner.Settings;
        public override string Value => inner.Value;
        public override string GetAttribute(int i) => inner.GetAttribute(i);
        public override string? GetAttribute(string name) => inner.GetAttribute(name);
        public override string? GetAttribute(string name, string? namespaceURI) => inner.GetAttribute(name, namespaceURI);
        public override string? LookupNamespace(string prefix) => inner.LookupNamespace(prefix);
        public override bool MoveToAttribute(string name) => inner.MoveToAttribute(name);
        public override bool MoveToAttribute(string name, string? ns) => inner.MoveToAttribute(name, ns);
        public override void MoveToAttribute(int i) => inner.MoveToAttribute(i);
        public override bool MoveToElement() => inner.MoveToElement();
        public override bool MoveToFirstAttribute() => inner.MoveToFirstAttribute();
        public override bool MoveToNextAttribute() => inner.MoveToNextAttribute();
        public override bool ReadAttributeValue() => inner.ReadAttributeValue();
        public override void ResolveEntity() => inner.ResolveEntity();
        public override void Close() => inner.Close();
        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                inner.Dispose();
            }
            base.Dispose(disposing);
        }
    }

    private static void SetCover(BookMetadata result, XElement? root, XNamespace ns, XElement? titleInfo)
    {
        var coverBytes = ExtractCoverBytes(root, ns, titleInfo);
        var coverMime = CoverMimeDetector.Detect(coverBytes);
        var validated = coverMime is null ? null : CoverValidator.Validate(coverBytes, coverMime);

        if (validated is null)
        {
            coverBytes = PlaceholderCoverGenerator.Create(result.Title, result.Author);
            coverMime = CoverMimeDetector.Jpeg;
        }
        else
        {
            coverBytes = validated.Bytes;
            coverMime = validated.ContentType;
        }

        result.CoverImage = coverBytes;
        result.CoverContentType = coverMime;
    }

    private static byte[]? ExtractCoverBytes(XElement? root, XNamespace ns, XElement? titleInfo)
    {
        var href = titleInfo?.Element(ns + "coverpage")?
            .Elements(ns + "image")
            .Select(e => e.Attributes()
                .FirstOrDefault(a => a.Name.LocalName == "href")?
                .Value)
            .FirstOrDefault(v => !string.IsNullOrWhiteSpace(v));

        if (href is null)
        {
            return null;
        }

        var id = href.TrimStart('#');

        var binary = root?.Elements(ns + "binary")
            .FirstOrDefault(b => string.Equals((string?)b.Attribute("id"), id, StringComparison.Ordinal))
            ?? root?.Elements(ns + "binary")
                .FirstOrDefault(b => string.Equals((string?)b.Attribute("id"), id, StringComparison.OrdinalIgnoreCase));

        if (binary is null || string.IsNullOrWhiteSpace(binary.Value))
        {
            return null;
        }

        try
        {
            return Convert.FromBase64String(binary.Value);
        }
        catch (FormatException)
        {
            return null;
        }
    }
}