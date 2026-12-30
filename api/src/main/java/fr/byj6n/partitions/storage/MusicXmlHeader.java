package fr.byj6n.partitions.storage;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.util.List;
import java.util.Set;
import java.util.stream.IntStream;
import javax.xml.XMLConstants;
import javax.xml.parsers.DocumentBuilder;
import javax.xml.parsers.DocumentBuilderFactory;
import javax.xml.parsers.ParserConfigurationException;
import javax.xml.transform.OutputKeys;
import javax.xml.transform.Transformer;
import javax.xml.transform.TransformerException;
import javax.xml.transform.TransformerFactory;
import javax.xml.transform.dom.DOMSource;
import javax.xml.transform.stream.StreamResult;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.core.io.Resource;
import org.w3c.dom.Document;
import org.w3c.dom.DocumentType;
import org.w3c.dom.Element;
import org.w3c.dom.Node;
import org.w3c.dom.NodeList;
import org.xml.sax.SAXException;

/**
 * Écrit l'en-tête de la partie dans son MusicXML : le document rangé par le worker garde ce
 * qu'Audiveris a lu (titre mal lu, partie nommée « Voice »), alors que MuseScore doit ouvrir la
 * partition sous le titre et l'instrument du PDF. Les notes ne sont pas touchées.
 */
final class MusicXmlHeader {

    private static final Logger log = LoggerFactory.getLogger(MusicXmlHeader.class);

    private static final String COMPOSER = "composer";
    private static final String ARRANGER = "arranger";

    /** Éléments qui précèdent l'identification dans un document MusicXML, dans l'ordre du format. */
    private static final Set<String> BEFORE_IDENTIFICATION = Set.of("work", "movement-number", "movement-title");

    /** Autres noms de la partie, tirés de la lecture : ils contrediraient le libellé. */
    private static final List<String> OTHER_NAMES =
            List.of("part-name-display", "part-abbreviation", "part-abbreviation-display");

    private MusicXmlHeader() {}

    /** Document avec cet en-tête ; tel quel s'il est illisible, plutôt que de le refuser au musicien. */
    static Resource write(Resource content, PartHeader header) {
        try (InputStream input = content.getInputStream()) {
            Document document = parser().parse(input);
            describe(document.getDocumentElement(), header);
            return new ByteArrayResource(serialize(document));
        } catch (SAXException exception) {
            log.warn("MusicXML illisible, servi sans son en-tête : {}", content.getDescription(), exception);
            return content;
        } catch (IOException exception) {
            throw new UncheckedIOException(exception);
        } catch (ParserConfigurationException | TransformerException exception) {
            throw new IllegalStateException(exception);
        }
    }

    private static void describe(Element score, PartHeader header) {
        // un seul titre : MuseScore ferait un sous-titre du second
        children(score, "movement-title").forEach(score::removeChild);
        child(child(score, "work", firstElement(score)), "work-title", null).setTextContent(header.title());

        Element identification = child(score, "identification", firstAfterTitles(score));
        children(identification, "creator").stream()
                .filter(creator -> Set.of(COMPOSER, ARRANGER).contains(creator.getAttribute("type")))
                .forEach(identification::removeChild);
        Node others = firstElement(identification);
        addCreator(identification, COMPOSER, header.composer(), others);
        addCreator(identification, ARRANGER, header.arranger(), others);

        // textes lus en haut de la page : MuseScore les afficherait à la place de l'en-tête
        children(score, "credit").forEach(score::removeChild);

        List<Element> parts = children(score, "part-list").stream()
                .flatMap(list -> children(list, "score-part").stream())
                .toList();
        if (parts.size() == 1) {
            name(parts.getFirst(), header.partLabel());
        }
    }

    private static void name(Element part, String label) {
        OTHER_NAMES.stream().flatMap(name -> children(part, name).stream()).forEach(part::removeChild);
        child(part, "part-name", firstElement(part)).setTextContent(label);
        children(part, "score-instrument").stream()
                .flatMap(instrument -> children(instrument, "instrument-name").stream())
                .forEach(name -> name.setTextContent(label));
    }

    private static void addCreator(Element identification, String type, @Nullable String name, @Nullable Node before) {
        if (name != null) {
            Element creator = identification.getOwnerDocument().createElement("creator");
            creator.setAttribute("type", type);
            creator.setTextContent(name);
            identification.insertBefore(creator, before);
        }
    }

    /** Premier enfant de ce nom, créé devant {@code before} (à la fin s'il est absent) s'il n'existe pas. */
    private static Element child(Element parent, String name, @Nullable Node before) {
        List<Element> existing = children(parent, name);
        if (!existing.isEmpty()) {
            return existing.getFirst();
        }
        Element created = parent.getOwnerDocument().createElement(name);
        parent.insertBefore(created, before);
        return created;
    }

    private static @Nullable Node firstElement(Element parent) {
        return elements(parent).stream().findFirst().orElse(null);
    }

    private static @Nullable Node firstAfterTitles(Element score) {
        return elements(score).stream()
                .filter(element -> !BEFORE_IDENTIFICATION.contains(element.getTagName()))
                .findFirst()
                .orElse(null);
    }

    private static List<Element> children(Element parent, String name) {
        return elements(parent).stream()
                .filter(element -> element.getTagName().equals(name))
                .toList();
    }

    private static List<Element> elements(Element parent) {
        NodeList nodes = parent.getChildNodes();
        return IntStream.range(0, nodes.getLength())
                .mapToObj(nodes::item)
                .filter(Element.class::isInstance)
                .map(Element.class::cast)
                .toList();
    }

    /** Analyseur qui ne lit que le document : ni DTD, ni entité externe. */
    private static DocumentBuilder parser() throws ParserConfigurationException {
        DocumentBuilderFactory factory = DocumentBuilderFactory.newInstance();
        factory.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true);
        factory.setFeature("http://xml.org/sax/features/external-general-entities", false);
        factory.setFeature("http://xml.org/sax/features/external-parameter-entities", false);
        factory.setFeature("http://apache.org/xml/features/nonvalidating/load-external-dtd", false);
        factory.setXIncludeAware(false);
        DocumentBuilder builder = factory.newDocumentBuilder();
        builder.setErrorHandler(null); // les erreurs sont levées, pas écrites sur la sortie d'erreur
        return builder;
    }

    private static byte[] serialize(Document document) throws TransformerException {
        TransformerFactory factory = TransformerFactory.newInstance();
        factory.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true);
        Transformer transformer = factory.newTransformer();
        DocumentType type = document.getDoctype();
        if (type != null && type.getSystemId() != null) {
            transformer.setOutputProperty(OutputKeys.DOCTYPE_SYSTEM, type.getSystemId());
            if (type.getPublicId() != null) {
                transformer.setOutputProperty(OutputKeys.DOCTYPE_PUBLIC, type.getPublicId());
            }
        }
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        transformer.transform(new DOMSource(document), new StreamResult(bytes));
        return bytes.toByteArray();
    }
}
