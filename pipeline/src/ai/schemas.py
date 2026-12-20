"""
Schémas Pydantic stricts pour la classification Web IA et l'analyse des emails Gmail.
Alignés sur les 11 catégories unifiées du calendrier Dunières.
"""

from typing import List, Literal, Optional
from pydantic import BaseModel, Field

CategoryLiteral = Literal[
    "Conseil Communal",
    "Conseil Intercommunal",
    "Commission",
    "Rendez-vous",
    "Événement Associatif",
    "Événement Culturel",
    "Enfance & Jeunesse",
    "Travaux & Voirie",
    "Services & Déchets",
    "Alertes & Météo",
    "Autre",
    "Non retenu",
]

UnifiedEventCategoryLiteral = Literal[
    "Conseil Communal",
    "Conseil Intercommunal",
    "Commission",
    "Rendez-vous",
    "Événement Associatif",
    "Événement Culturel",
    "Enfance & Jeunesse",
    "Travaux & Voirie",
    "Services & Déchets",
    "Alertes & Météo",
    "Autre",
]

ImportanceLiteral = Literal["high", "normal", "low"]
ContentTypeLiteral = Literal["event", "alert", "info", "news"]


class ClassifiedEvent(BaseModel):
    """Représentation structurée et validée d'un événement issu du Web."""

    is_public_interest: bool = Field(
        description=(
            "True si l'information relève de l'intérêt public local, du mandat municipal/intercommunal "
            "ou d'une manifestation associative/culturelle ouverte au public. False s'il s'agit d'un fait divers "
            "individuel, de vie privée, d'un portrait/ouverture d'entreprise privée, d'un publi-reportage, "
            "d'un compte-rendu sportif passé sans événement à venir, ou d'une sortie de livre sans rencontre publique datée."
        )
    )
    rejection_reason: Optional[str] = Field(
        default=None,
        description="Raison du rejet si is_public_interest est False.",
    )
    title: str = Field(
        description="Titre sobre, clair et informatif pour les administrés, commençant par une majuscule (max 120 caractères)."
    )
    summary: str = Field(
        description="Résumé factuel, clair et soigné de l'information en 1 à 3 phrases complètes."
    )
    category: CategoryLiteral = Field(
        description="Catégorie officielle exacte parmi les 11 catégories unifiées ou 'Non retenu'."
    )
    badge: str = Field(
        default="Information",
        description="Badge court (ex: 'Arrêté / Travaux', 'Animation', 'Conseil Municipal', 'Culture', 'Alerte Publique').",
    )
    location: str = Field(
        default="Dunières / Haut Pays du Velay",
        description="Lieu précis de l'événement ou des travaux.",
    )
    importance: ImportanceLiteral = Field(
        default="normal",
        description="'high' pour alertes, arrêtés critiques et conseils ; 'normal' pour animations ; 'low' pour annonces secondaires.",
    )
    content_type: ContentTypeLiteral = Field(
        default="event",
        description="Nature éditoriale : 'event', 'alert', 'info' ou 'news'.",
    )
    price: Optional[str] = Field(
        default=None,
        description="Tarif d'entrée/inscription explicite uniquement, ou null.",
    )
    start_date: Optional[str] = Field(
        default=None,
        description="Date de début au format YYYY-MM-DD ou null.",
    )
    end_date: Optional[str] = Field(
        default=None,
        description="Date de fin au format YYYY-MM-DD ou null.",
    )
    start_time: Optional[str] = Field(
        default=None,
        description="Heure de début principale au format 24h HH:MM ou null.",
    )
    end_time: Optional[str] = Field(
        default=None,
        description="Heure de fin principale au format 24h HH:MM ou null.",
    )
    additional_slots: List[str] = Field(
        default_factory=list,
        description="Créneaux horaires supplémentaires le même jour au format 'HH:MM-HH:MM'.",
    )


class EmailExtractedEvent(BaseModel):
    """Événement ou réunion extrait d'un email de l'élu."""

    title: str = Field(
        description="Titre clair de la réunion, convocation ou manifestation (max 120 caractères)."
    )
    description: str = Field(
        description="Résumé clair du contenu utile (ordre du jour, contexte, modalités)."
    )
    category: UnifiedEventCategoryLiteral = Field(
        description="Catégorie la plus adaptée parmi les 11 catégories unifiées."
    )
    location: str = Field(
        default="Dunières",
        description="Lieu précis ou lien visio si indiqué.",
    )
    start_date: str = Field(
        description="Date de début obligatoire au format YYYY-MM-DD."
    )
    end_date: Optional[str] = Field(
        default=None,
        description="Date de fin au format YYYY-MM-DD si différente, sinon null.",
    )
    start_time: Optional[str] = Field(
        default=None,
        description="Heure de début au format HH:MM (24h) ou null si toute la journée.",
    )
    end_time: Optional[str] = Field(
        default=None,
        description="Heure de fin au format HH:MM (24h) ou null.",
    )
    suggested_private: bool = Field(
        default=True,
        description="True pour réunion interne, convocation conseil/commission, rendez-vous de travail ; False pour événement ouvert au public.",
    )
    price: Optional[str] = Field(
        default=None,
        description="Tarif si mentionné, sinon null.",
    )


class ActionItem(BaseModel):
    """Action précise ou réponse attendue détectée dans un email."""

    title: str = Field(
        description="Action concrète et courte à réaliser par l'élu (max 110 caractères)."
    )
    deadline: Optional[str] = Field(
        default=None,
        description="Date limite au format YYYY-MM-DD si mentionnée, sinon null.",
    )
    priority: Literal["high", "normal"] = Field(
        default="normal",
        description="'high' si urgent ou échéance proche / réponse obligatoire.",
    )


class EmailAnalysisResult(BaseModel):
    """Résultat complet d'analyse d'un email reçu sur mj.dunieres@gmail.com."""

    is_relevant_to_mandate: bool = Field(
        description="False uniquement pour les spams, newsletters publicitaires commerciales ou notifications automatiques sans intérêt."
    )
    summary_one_liner: str = Field(
        description="Résumé ultra-concis en 1 phrase (max 160 caractères) pour le briefing WhatsApp matinal."
    )
    events: List[EmailExtractedEvent] = Field(
        default_factory=list,
        description="Liste des réunions, convocations ou événements datés trouvés dans le mail ou ses pièces jointes.",
    )
    action_items: List[ActionItem] = Field(
        default_factory=list,
        description="Liste des actions précises demandées à l'élu (répondre avant le..., signer, voter, envoyer un document...).",
    )


class DocumentEventList(BaseModel):
    """Liste d'événements datés extraits d'un agenda ou document multi-événements (Calaméo, PDF)."""

    events: List[ClassifiedEvent] = Field(
        default_factory=list,
        description="Liste de tous les événements publics datés trouvés dans le document (max 40).",
    )
