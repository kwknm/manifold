using BookMetadata.Parsers;
using BookMetadata.Tests.Unit.TestData;
using Shared;

namespace BookMetadata.Tests.Unit;

public class ReadingStatsTests
{
    [Theory]
    [InlineData("кто-то l'été", 2)]
    [InlineData("l’été — это 42.5 процента", 5)]
    [InlineData("??? --- ...", 0)]
    [InlineData("Один, два, три!", 3)]
    public void Tokenizer_CountsWordsByContract(string text, int expected)
    {
        Assert.Equal(expected, WordTokenizer.CountWords(text));
    }

    [Fact]
    public void EpubAndFb2_SameText_GiveSameWordCount()
    {
        const string text = "один два-три l'été";
        var epub = EpubBuilder.Create("Book", "Author", "isbn", text);
        var fb2 = Fb2Builder.ToStream($"""
            <?xml version="1.0" encoding="utf-8"?>
            <FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0">
              <description><title-info><book-title>Excluded title words</book-title></title-info></description>
              <body><section><p>{text}</p></section></body>
            </FictionBook>
            """);

        var epubResult = new EpubParser().Parse(epub);
        var fb2Result = new Fb2Parser().Parse(fb2);

        Assert.False(epubResult.IsError);
        Assert.False(fb2Result.IsError);
        Assert.Equal(3, epubResult.Value.WordCount);
        Assert.Equal(3, fb2Result.Value.WordCount);
        Assert.False(epubResult.Value.WordCountIsEstimated);
        Assert.False(fb2Result.Value.WordCountIsEstimated);
    }

    [Fact]
    public void Epub_SkipsScriptsStylesCommentsAndHead_DecodesEntities_CountsHeadings()
    {
        const string text =
            "<h1>Заголовок</h1><p>кто-то &amp; l&#39;été</p>" +
            "<script>скрытое слово</script><style>.hidden{}</style>" +
            "<!-- скрытое --><noscript>нет</noscript>";
        var stream = EpubBuilder.Create("Book", "Author", "isbn", text);

        var result = new EpubParser().Parse(stream);

        Assert.False(result.IsError);
        Assert.Equal(3, result.Value.WordCount);
    }

    [Fact]
    public void Epub_CountReadingStats_DoesNotRequireCoverExtraction()
    {
        var stream = EpubBuilder.Create("Book", "Author", "isbn", "пять слов здесь и ещё");

        var result = new EpubParser().CountReadingStats(stream);

        Assert.False(result.IsError);
        Assert.Equal(5, result.Value.WordCount);
        Assert.False(result.Value.WordCountIsEstimated);
    }

    [Fact]
    public void Fb2_CountsBodiesIncludingNotes_ExcludesDescriptionAndBinary_SeparatesNodes()
    {
        var stream = Fb2Builder.ToStream("""
            <?xml version="1.0" encoding="utf-8"?>
            <FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0">
              <description><title-info><book-title>Excluded description words</book-title></title-info></description>
              <body>
                <section>
                  <title><p>Глава</p></title>
                  <p>один</p><p>два-три</p>
                </section>
              </body>
              <body name="notes"><section><p>сноска</p></section></body>
              <binary id="c">AAAA</binary>
            </FictionBook>
            """);

        var result = new Fb2Parser().Parse(stream);

        Assert.False(result.IsError);
        Assert.Equal(4, result.Value.WordCount);
    }

    [Fact]
    public void Fb2Zip_CountReadingStats_Works()
    {
        var xml = """
            <?xml version="1.0" encoding="utf-8"?>
            <FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0">
              <description><title-info><book-title>Zipped</book-title></title-info></description>
              <body><p>один два</p></body>
            </FictionBook>
            """;
        var stream = Fb2Builder.CreateZip("book.fb2", xml);

        var result = new Fb2Parser().CountReadingStats(stream);

        Assert.False(result.IsError);
        Assert.Equal(2, result.Value.WordCount);
    }

    [Fact]
    public void Pdf_EstimatesWordsByPages_AndMarksEstimated()
    {
        var stream = PdfBuilder.Create("Book", "Author");

        var parsed = new PdfParser().Parse(PdfBuilder.Create("Book", "Author"));
        var stats = new PdfParser().CountReadingStats(stream);

        Assert.False(parsed.IsError);
        Assert.Equal(250, parsed.Value.WordCount);
        Assert.True(parsed.Value.WordCountIsEstimated);

        Assert.False(stats.IsError);
        Assert.Equal(250, stats.Value.WordCount);
        Assert.True(stats.Value.WordCountIsEstimated);
    }

    [Fact]
    public void BookParser_CountReadingStats_UsesValidatedFormat()
    {
        var parser = new BookParser();
        var stream = PdfBuilder.Create();

        var result = parser.CountReadingStats(BookFormats.Pdf, stream);

        Assert.False(result.IsError);
        Assert.Equal(250, result.Value.WordCount);
    }
}
