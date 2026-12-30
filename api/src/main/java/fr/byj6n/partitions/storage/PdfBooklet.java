package fr.byj6n.partitions.storage;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.util.ArrayList;
import java.util.List;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.multipdf.PDFMergerUtility;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.interactive.documentnavigation.destination.PDPageFitDestination;
import org.apache.pdfbox.pdmodel.interactive.documentnavigation.outline.PDDocumentOutline;
import org.apache.pdfbox.pdmodel.interactive.documentnavigation.outline.PDOutlineItem;

/** PDF mis bout à bout, avec un signet au début de chacun pour s'y rendre directement. */
final class PdfBooklet {

    private PdfBooklet() {}

    static byte[] merge(List<Download.Chapter> chapters, String title) {
        // les documents ajoutés restent ouverts jusqu'à l'écriture : leurs pages y sont encore lues
        List<PDDocument> sources = new ArrayList<>();
        try (PDDocument booklet = new PDDocument()) {
            PDFMergerUtility merger = new PDFMergerUtility();
            PDDocumentOutline outline = new PDDocumentOutline();
            for (Download.Chapter chapter : chapters) {
                PDDocument source = Loader.loadPDF(chapter.pdf().getContentAsByteArray());
                sources.add(source);
                int firstPage = booklet.getNumberOfPages();
                merger.appendDocument(booklet, source);
                outline.addLast(bookmark(chapter.title(), booklet, firstPage));
            }
            booklet.getDocumentCatalog().setDocumentOutline(outline);
            booklet.getDocumentInformation().setTitle(title);
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            booklet.save(bytes);
            return bytes.toByteArray();
        } catch (IOException exception) {
            throw new UncheckedIOException(exception);
        } finally {
            sources.forEach(PdfBooklet::close);
        }
    }

    private static PDOutlineItem bookmark(String title, PDDocument booklet, int page) {
        PDPageFitDestination destination = new PDPageFitDestination();
        destination.setPage(booklet.getPage(page));
        PDOutlineItem item = new PDOutlineItem();
        item.setTitle(title);
        item.setDestination(destination);
        return item;
    }

    private static void close(PDDocument document) {
        try {
            document.close();
        } catch (IOException exception) {
            throw new UncheckedIOException(exception);
        }
    }
}
