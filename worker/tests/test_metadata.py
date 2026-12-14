import pytest

from pipeline.errors import MetadataError
from pipeline.metadata import MetadataOverrides, drop_title_echo, extract_metadata
from pipeline.musicxml import notes_in, parse_score
from tests.builders import build_score_xml

_CREDITS = "".join(
    [
        '<credit page="1"><credit-words font-size="24" justify="center">',
        "La Marche des Rois</credit-words></credit>",
        '<credit page="1"><credit-words font-size="10" justify="right">',
        "Trad. arr. P. Martin</credit-words></credit>",
        '<credit page="1"><credit-type>composer</credit-type>',
        "<credit-words>Traditionnel</credit-words></credit>",
    ]
)


def _with_credits(xml: str) -> str:
    return xml.replace("<part-list>", _CREDITS + "<part-list>", 1)


def test_titre_compositeur_instrument_et_pupitre_sont_extraits(short_part_xml: str) -> None:
    metadata = extract_metadata(short_part_xml)
    assert metadata.title == "Marche d'essai"
    assert metadata.composer == "Anonyme"
    assert metadata.part_name == "Trompette Sib 1"
    assert metadata.instrument is not None
    assert metadata.instrument.key == "trompette-sib"
    assert metadata.pupitre == 1
    assert metadata.part_label == "Trompette Sib 1"


def test_le_titre_peut_venir_des_credits_de_la_page() -> None:
    xml = _with_credits(build_score_xml(title=None, composer=None))
    metadata = extract_metadata(xml)
    assert metadata.title == "La Marche des Rois"
    assert metadata.composer == "Traditionnel"
    assert metadata.arranger == "P. Martin"


def test_sans_titre_reconnu_le_nom_du_fichier_est_utilise() -> None:
    xml = build_score_xml(title=None)
    assert extract_metadata(xml, filename="marche_des_rois-v2.pdf").title == "Marche des rois v2"
    assert extract_metadata(xml).title == "Sans titre"


def test_le_titre_des_proprietes_du_pdf_sert_quand_la_page_n_en_montre_pas() -> None:
    # Cas des PDF de l'application : Audiveris prend leur titre pour une indication de jeu.
    xml = build_score_xml(title=None)
    metadata = extract_metadata(xml, document_title="Marche de la Fanfare", filename="scan.pdf")
    assert metadata.title == "Marche de la Fanfare"


def test_le_titre_lu_sur_la_page_prime_sur_celui_des_proprietes_du_pdf() -> None:
    xml = _with_credits(build_score_xml(title=None, composer=None))
    metadata = extract_metadata(xml, document_title="Microsoft Word - partition")
    assert metadata.title == "La Marche des Rois"


def test_les_informations_saisies_priment_sur_la_reconnaissance(short_part_xml: str) -> None:
    overrides = MetadataOverrides(
        title="Aux Champs-Élysées",
        composer="M. Wilsh",
        arranger="J. Dupont",
        instrument="saxophone-alto",
        pupitre=2,
    )
    metadata = extract_metadata(short_part_xml, overrides=overrides)
    assert metadata.title == "Aux Champs-Élysées"
    assert metadata.composer == "M. Wilsh"
    assert metadata.arranger == "J. Dupont"
    assert metadata.instrument is not None
    assert metadata.instrument.key == "saxophone-alto"
    assert metadata.pupitre == 2
    assert metadata.part_label == "Saxophone alto Mib 2"


def test_un_instrument_inconnu_garde_le_nom_de_la_partie() -> None:
    metadata = extract_metadata(build_score_xml(part_names=("Kazoo solo",)))
    assert metadata.instrument is None
    assert metadata.pupitre is None
    assert metadata.part_label == "Kazoo solo"


def test_une_partie_sans_nom_ni_instrument_a_un_libelle_generique() -> None:
    metadata = extract_metadata(build_score_xml(part_names=("",)))
    assert metadata.part_label == "Partie"


def test_un_instrument_saisi_inconnu_est_refuse(short_part_xml: str) -> None:
    with pytest.raises(MetadataError, match="kazoo"):
        extract_metadata(short_part_xml, overrides=MetadataOverrides(instrument="kazoo"))


def test_un_document_illisible_est_refuse() -> None:
    with pytest.raises(MetadataError, match="illisible"):
        extract_metadata("<score-partwise")


def _audiveris_like(credits: list[tuple[str, str | None, int]], part_name: str = "Voice") -> str:
    """En-tête tel qu'Audiveris l'écrit : crédits OCR (texte, type, taille), y compris les
    numéros de mesure et de page, et ligne d'instrument prise pour un compositeur."""
    xml = build_score_xml(title=None, composer=None, part_names=(part_name,))
    elements: list[str] = []
    for text, kind, size in credits:
        typed = f"<credit-type>{kind}</credit-type>" if kind else ""
        words = f'<credit-words font-size="{size}">{text}</credit-words>'
        elements.append(f'<credit page="1">{typed}{words}</credit>')
    composers = "".join(
        f'<creator type="composer">{text}</creator>' for text, kind, _ in credits if kind
    )
    xml = xml.replace("<identification>", f"<identification>{composers}", 1)
    return xml.replace("<part-list>", "".join(elements) + "<part-list>", 1)


def test_un_nom_de_partie_par_defaut_d_audiveris_est_ignore() -> None:
    for default_name in ("Voice", "Piano", "NoName"):
        metadata = extract_metadata(_audiveris_like([], part_name=default_name))
        assert metadata.part_name is None
        assert metadata.part_label == "Partie"


def test_l_instrument_imprime_sur_la_page_est_reconnu() -> None:
    xml = _audiveris_like(
        [("Marche de la Fanfare", None, 13), ("Trompette Sib 2", "composer", 9), ("13", None, 9)]
    )
    metadata = extract_metadata(xml)
    assert metadata.title == "Marche de la Fanfare"
    assert metadata.part_name == "Trompette Sib 2"
    assert metadata.instrument is not None
    assert metadata.instrument.key == "trompette-sib"
    assert metadata.pupitre == 2
    assert metadata.composer is None


def test_le_vrai_compositeur_est_garde_a_cote_de_l_instrument() -> None:
    xml = _audiveris_like([("Trompette Sib 2", "composer", 9), ("Jean Martin", "composer", 9)])
    assert extract_metadata(xml).composer == "Jean Martin"


def test_le_nom_qui_suit_une_ligne_terminee_par_by_est_le_compositeur() -> None:
    # en-tête lu par Audiveris : il range toutes les lignes de droite en compositeur
    xml = _audiveris_like(
        [
            ("LA GRANDE PARADE", None, 27),
            ("Words and Music by", "composer", 13),
            ("Clarinet 1", None, 18),
            ("Jeanne Martin and Paul Durand", "composer", 12),
            ("arranged by LUC MOREAU", "composer", 11),
            ("percussion by Marc Petit", "composer", 9),
        ]
    )
    metadata = extract_metadata(xml)
    assert metadata.composer == "Jeanne Martin and Paul Durand"
    assert metadata.arranger == "Luc Moreau"


@pytest.mark.parametrize(
    ("line", "role", "name"),
    [
        ("Music by Jean Martin", "composer", "Jean Martin"),
        ("Musique de Jean de La Fontaine", "composer", "Jean de La Fontaine"),
        ("Paroles et musique : Léa Roux", "composer", "Léa Roux"),
        ("Composé par Léa Roux", "composer", "Léa Roux"),
        ("arr. Paul Durand", "arranger", "Paul Durand"),
        ("Arrangement : Paul Durand", "arranger", "Paul Durand"),
        ("Arrangé par PAUL DURAND", "arranger", "Paul Durand"),
        ("arranged by pAUL DURAND", "arranger", "Paul Durand"),  # capitale mal lue
        ("Trad. arr. P. MARTIN", "arranger", "P. Martin"),
    ],
)
def test_le_role_ecrit_sur_la_ligne_designe_la_personne(line: str, role: str, name: str) -> None:
    metadata = extract_metadata(_audiveris_like([(line, None, 10)]))
    assert (metadata.composer, metadata.arranger) == (
        (name, None) if role == "composer" else (None, name)
    )


def test_une_personne_d_un_autre_role_n_est_pas_retenue() -> None:
    xml = _audiveris_like(
        [
            ("Lyrics by Léa Roux", "composer", 9),
            ("Paroles de Léa Roux", "composer", 9),
            ("percussion by Marc Petit", "composer", 9),
        ]
    )
    metadata = extract_metadata(xml)
    assert (metadata.composer, metadata.arranger) == (None, None)


def test_une_ligne_terminee_par_by_sans_nom_n_est_pas_un_compositeur() -> None:
    xml = _audiveris_like([("Words and Music by", "composer", 13)])
    assert extract_metadata(xml).composer is None


def test_les_numeros_de_mesure_et_de_page_ne_font_pas_un_titre() -> None:
    xml = _audiveris_like([("25", None, 14), ("1/2", None, 6)])
    assert extract_metadata(xml, filename="marche.pdf").title == "Marche"


def test_le_titre_recopie_dans_une_mesure_est_retire() -> None:
    # Audiveris lit parfois le titre comme un texte au-dessus de la portée.
    xml = build_score_xml(title=None, words={2: "Au Clair de la lune", 3: "rit."})
    cleaned = drop_title_echo(xml, "Au clair de la lune")
    assert "Au Clair de la lune" not in cleaned
    assert "rit." in cleaned
    assert len(notes_in(parse_score(cleaned))) == len(notes_in(parse_score(xml)))


def test_sans_titre_recopie_la_partie_est_rendue_telle_quelle() -> None:
    xml = build_score_xml(words={3: "rit."})
    assert drop_title_echo(xml, "Marche d'essai") == xml


def test_un_titre_vide_ou_un_document_illisible_ne_sont_pas_retouches() -> None:
    xml = build_score_xml(words={2: "Marche"})
    assert drop_title_echo(xml, "  ") == xml
    assert drop_title_echo("<pas-du-musicxml", "Marche") == "<pas-du-musicxml"
