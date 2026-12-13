"""Exceptions métier : leur message est affiché tel quel à l'utilisateur."""


class PipelineError(Exception):
    """Erreur de traitement d'une partition, avec un message compréhensible."""

    def __init__(self, message: str, *, details: str = "") -> None:
        super().__init__(message)
        self.message = message
        self.details = details
        """Informations techniques (journal d'un outil…), destinées aux administrateurs."""


class IngestError(PipelineError):
    """Le fichier déposé ne peut pas être lu."""


class PreprocessError(PipelineError):
    """L'image ne contient pas de portée exploitable."""


class OmrError(PipelineError):
    """La reconnaissance musicale a échoué."""


class ValidationError(PipelineError):
    """Le résultat de la reconnaissance est inutilisable."""


class MetadataError(PipelineError):
    """Les informations de la partition ne peuvent pas être établies."""


class TransposeError(PipelineError):
    """La transposition demandée est impossible."""


class LayoutError(PipelineError):
    """La musique ne peut pas être mise en page."""


class RenderError(PipelineError):
    """Le PDF ne peut pas être produit."""
