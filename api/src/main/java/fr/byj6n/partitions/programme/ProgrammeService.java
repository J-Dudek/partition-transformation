package fr.byj6n.partitions.programme;

import fr.byj6n.partitions.catalogue.CatalogueService;
import fr.byj6n.partitions.catalogue.PartDto;
import fr.byj6n.partitions.catalogue.PieceDto;
import fr.byj6n.partitions.common.ApiException;
import fr.byj6n.partitions.instrument.Instrument;
import fr.byj6n.partitions.instrument.InstrumentCatalogue;
import fr.byj6n.partitions.member.MemberIdentity;
import fr.byj6n.partitions.member.MemberService;
import fr.byj6n.partitions.storage.Download;
import fr.byj6n.partitions.storage.Orientation;
import java.time.Clock;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Programmes de concert : tout membre en crée et les consulte ; seuls leur auteur et les
 * administrateurs les modifient.
 */
@Service
@Transactional(readOnly = true)
public class ProgrammeService {

    static final String NOT_FOUND = "Ce programme n'existe pas.";
    static final String NOT_EDITABLE = "Seuls l'auteur du programme et les administrateurs peuvent le modifier.";
    static final String INSTRUMENT_REQUIRED = "Indiquez votre instrument.";
    static final String NO_PART = "Aucun morceau de ce programme n'a de partie pour cet instrument.";

    private final ProgrammeRepository programmes;
    private final CatalogueService catalogue;
    private final InstrumentCatalogue instruments;
    private final MemberService members;
    private final Clock clock;

    ProgrammeService(
            ProgrammeRepository programmes,
            CatalogueService catalogue,
            InstrumentCatalogue instruments,
            MemberService members,
            Clock clock) {
        this.programmes = programmes;
        this.catalogue = catalogue;
        this.instruments = instruments;
        this.members = members;
        this.clock = clock;
    }

    public List<ProgrammeSummary> list() {
        return programmes.summaries();
    }

    /** Programme avec, pour chaque morceau, la partie de cet instrument et de cette voix ({@link PartChoice}). */
    public ProgrammeDto get(MemberIdentity actor, UUID id, @Nullable String instrument, @Nullable Integer pupitre) {
        Programme programme = find(id);
        List<ProgrammeDto.Entry> entries = pieces(actor, programme).stream()
                .map(piece -> new ProgrammeDto.Entry(
                        piece.id(),
                        piece.title(),
                        piece.composer(),
                        piece.arranger(),
                        PartChoice.choose(piece.parts(), instrument, pupitre).orElse(null)))
                .toList();
        UUID author = programme.getCreatedBy();
        return new ProgrammeDto(
                programme.getId(),
                programme.getName(),
                programme.getEventDate(),
                programme.isEditableBy(actor),
                members.displayNames(List.of(author)).get(author),
                entries);
    }

    /** Un seul PDF : la partie de ce musicien pour chaque morceau qui en a une, dans l'ordre du concert. */
    public Download booklet(
            MemberIdentity actor, UUID id, String instrument, @Nullable Integer pupitre, Orientation orientation) {
        Programme programme = find(id);
        Instrument played = instruments.known(instrument);
        if (played == null) {
            throw ApiException.badRequest(INSTRUMENT_REQUIRED);
        }
        List<Download.Chapter> chapters = pieces(actor, programme).stream()
                .flatMap(piece -> chapter(piece, played, pupitre, orientation).stream())
                .toList();
        if (chapters.isEmpty()) {
            throw ApiException.notFound(NO_PART);
        }
        return Download.booklet(chapters, orientation.pdf(), programme.getName(), played.label(pupitre));
    }

    @Transactional
    public ProgrammeDto create(MemberIdentity actor, ProgrammeRequest request) {
        Programme programme = programmes.saveAndFlush(new Programme(
                request.name().strip(), request.date(), known(request.pieceIds()), actor.id(), clock.instant()));
        return get(actor, programme.getId(), null, null);
    }

    @Transactional
    public ProgrammeDto update(MemberIdentity actor, UUID id, ProgrammeRequest request) {
        Programme programme = editable(actor, id);
        programme.describe(request.name().strip(), request.date(), known(request.pieceIds()));
        programmes.flush();
        return get(actor, id, null, null);
    }

    @Transactional
    public void delete(MemberIdentity actor, UUID id) {
        programmes.delete(editable(actor, id));
    }

    private Optional<Download.Chapter> chapter(
            PieceDto piece, Instrument played, @Nullable Integer pupitre, Orientation orientation) {
        return PartChoice.choose(piece.parts(), played.key(), pupitre)
                .map(PartDto::id)
                .map(part -> new Download.Chapter(
                        piece.title(),
                        catalogue.download(part, orientation.pdf()).content()));
    }

    /** Morceaux du programme, dans son ordre. */
    private List<PieceDto> pieces(MemberIdentity actor, Programme programme) {
        return programme.getPieceIds().stream()
                .map(piece -> catalogue.piece(actor, piece))
                .toList();
    }

    /** Chaque morceau une seule fois ; refusé si l'un d'eux a quitté le catalogue. */
    private List<UUID> known(List<UUID> pieceIds) {
        List<UUID> distinct = pieceIds.stream().distinct().toList();
        catalogue.requirePieces(distinct);
        return distinct;
    }

    private Programme editable(MemberIdentity actor, UUID id) {
        Programme programme = find(id);
        if (!programme.isEditableBy(actor)) {
            throw ApiException.forbidden(NOT_EDITABLE);
        }
        return programme;
    }

    private Programme find(UUID id) {
        return programmes.findById(id).orElseThrow(() -> ApiException.notFound(NOT_FOUND));
    }
}
