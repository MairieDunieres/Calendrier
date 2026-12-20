export const CATEGORY_CONFIG = {
  // Internes / Mairie
  'Conseil Communal': {
    classes: 'bg-blue-900 text-white border-blue-950',
    dot: 'bg-blue-900',
    group: 'internal',
  },
  'Conseil Intercommunal': {
    classes: 'bg-sky-600 text-white border-sky-700',
    dot: 'bg-sky-600',
    group: 'internal',
  },
  'Commission': {
    classes: 'bg-orange-500 text-white border-orange-600',
    dot: 'bg-orange-500',
    group: 'internal',
  },
  'Rendez-vous': {
    classes: 'bg-slate-600 text-white border-slate-700',
    dot: 'bg-slate-600',
    group: 'internal',
  },

  // Vie locale / Citoyen
  'Événement Associatif': {
    classes: 'bg-emerald-600 text-white border-emerald-700',
    dot: 'bg-emerald-600',
    group: 'local',
  },
  'Événement Culturel': {
    classes: 'bg-purple-600 text-white border-purple-700',
    dot: 'bg-purple-600',
    group: 'local',
  },
  'Enfance & Jeunesse': {
    classes: 'bg-pink-500 text-white border-pink-600',
    dot: 'bg-pink-500',
    group: 'local',
  },
  'Travaux & Voirie': {
    classes: 'bg-amber-500 text-slate-950 border-amber-600',
    dot: 'bg-amber-500',
    group: 'local',
  },
  'Services & Déchets': {
    classes: 'bg-teal-600 text-white border-teal-700',
    dot: 'bg-teal-600',
    group: 'local',
  },
  'Alertes & Météo': {
    classes: 'bg-red-600 text-white border-red-700',
    dot: 'bg-red-600',
    group: 'local',
  },
  'Autre': {
    classes: 'bg-slate-200 text-slate-800 border-slate-300',
    dot: 'bg-slate-400',
    group: 'local',
  },
};

export const CATEGORY_COLORS = Object.fromEntries(
  Object.entries(CATEGORY_CONFIG).map(([key, val]) => [key, val.classes])
);

export const CATEGORIES = Object.keys(CATEGORY_CONFIG);

export const INTERNAL_CATEGORIES = Object.entries(CATEGORY_CONFIG)
  .filter(([, val]) => val.group === 'internal')
  .map(([key]) => key);

export const NON_PARTICIPATIVE_CATEGORIES = [
  'Travaux & Voirie',
  'Alertes & Météo',
  'Services & Déchets',
];

export const PUBLIC_SUBMISSION_CATEGORIES = [
  'Événement Associatif',
  'Événement Culturel',
  'Enfance & Jeunesse',
  'Travaux & Voirie',
  'Services & Déchets',
  'Autre',
];

export function getCategoryStyle(category) {
  return CATEGORY_COLORS[category] || CATEGORY_COLORS['Autre'];
}

export function getCategoryDot(category) {
  return (CATEGORY_CONFIG[category] || CATEGORY_CONFIG['Autre']).dot;
}

export function isDefaultParticipativeCategory(category) {
  return !NON_PARTICIPATIVE_CATEGORIES.includes(category);
}

export const SOURCE_TYPE_LABELS = {
  manual: 'Mairie / Manuel',
  web_ai: 'Import Web IA',
  gmail_ai: 'Mail IA',
  public_submission: 'Proposition citoyenne',
};

const NEIGHBOR_COMMUNE_TOKENS = [
  'montfaucon',
  'riotord',
  'raucoules',
  'saint-bonnet',
  'st-bonnet',
  'saint bonnet',
  'st bonnet',
  'saint-romain',
  'st-romain',
  'saint romain',
  'st romain',
  'montregard',
  'saint-julien',
  'st-julien',
  'saint julien',
  'st julien',
  'tence',
  'lapte',
  'grazac',
  'yssingeaux',
  'brioude',
  'le puy',
  'monistrol',
  'sainte-sigolene',
  'les villettes',
];

function normalizeScopeText(value) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function getEventScope(event) {
  if (!event) return 'dunieres';
  if (event.ai_metadata?.scope === 'dunieres') return 'dunieres';
  if (event.ai_metadata?.scope === 'territory') return 'territory';
  if (event.is_private || INTERNAL_CATEGORIES.includes(event.category)) {
    return 'dunieres';
  }

  const loc = normalizeScopeText(event.location);
  if (loc.includes('dunieres')) return 'dunieres';
  if (NEIGHBOR_COMMUNE_TOKENS.some((token) => loc.includes(token))) {
    return 'territory';
  }

  const title = normalizeScopeText(event.title);
  if (title.includes('dunieres')) return 'dunieres';
  if (NEIGHBOR_COMMUNE_TOKENS.some((token) => title.includes(token))) {
    return 'territory';
  }

  return 'dunieres';
}

export function isTerritoryEvent(event) {
  return getEventScope(event) === 'territory';
}
