import { format } from 'date-fns';

const PUBLIC_BASE_URL = 'https://mairiedunieres.github.io/Calendrier/';

function toGoogleUtcDate(date, isAllDay = false) {
  const d = new Date(date);
  if (isAllDay) {
    return format(d, 'yyyyMMdd');
  }
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

export function buildGoogleCalendarUrl(event) {
  const start = new Date(event.start_time);
  let end = new Date(event.end_time);
  const isAllDay = Boolean(event.all_day);

  if (isAllDay) {
    // Google Calendar all-day end date is exclusive
    end = new Date(end.getTime() + 24 * 60 * 60 * 1000);
  }

  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: event.title || 'Événement Dunières',
    dates: `${toGoogleUtcDate(start, isAllDay)}/${toGoogleUtcDate(end, isAllDay)}`,
  });

  const descParts = [];
  if (event.description) descParts.push(event.description);
  if (event.price) descParts.push(`Tarif : ${event.price}`);
  if (event.source_url) descParts.push(`Source : ${event.source_url}`);
  if (descParts.length > 0) params.set('details', descParts.join('\n\n'));
  if (event.location) params.set('location', event.location);

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function escapeIcsText(str = '') {
  return String(str)
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\n/g, '\\n');
}

function formatIcsUtc(date) {
  return new Date(date).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function eventToVeventLines(event) {
  const start = new Date(event.start_time);
  const end = new Date(event.end_time);
  const dtstamp = formatIcsUtc(new Date());
  const uid = `${event.id || Math.random().toString(36).slice(2)}@calendrier.dunieres.fr`;

  const descParts = [];
  if (event.description) descParts.push(event.description);
  if (event.price) descParts.push(`Tarif : ${event.price}`);
  if (event.source_url) descParts.push(`Source : ${event.source_url}`);

  const lines = [
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${dtstamp}`,
  ];

  if (event.all_day) {
    const endExclusive = new Date(end.getTime() + 24 * 60 * 60 * 1000);
    lines.push(`DTSTART;VALUE=DATE:${format(start, 'yyyyMMdd')}`);
    lines.push(`DTEND;VALUE=DATE:${format(endExclusive, 'yyyyMMdd')}`);
  } else {
    lines.push(`DTSTART:${formatIcsUtc(start)}`);
    lines.push(`DTEND:${formatIcsUtc(end)}`);
  }

  lines.push(`SUMMARY:${escapeIcsText(event.title || 'Événement Dunières')}`);
  if (descParts.length > 0) {
    lines.push(`DESCRIPTION:${escapeIcsText(descParts.join('\n\n'))}`);
  }
  if (event.location) {
    lines.push(`LOCATION:${escapeIcsText(event.location)}`);
  }
  if (event.category) {
    lines.push(`CATEGORIES:${escapeIcsText(event.category)}`);
  }
  if (event.source_url) {
    lines.push(`URL:${event.source_url}`);
  }
  lines.push('END:VEVENT');
  return lines;
}

function triggerDownload(content, filename) {
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function downloadEventIcs(event) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Commune de Dunieres//Calendrier Unifie//FR',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    ...eventToVeventLines(event),
    'END:VCALENDAR',
  ];
  const slug = (event.title || 'evenement')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
  triggerDownload(lines.join('\r\n') + '\r\n', `${slug || 'evenement'}.ics`);
}

export function downloadCalendarIcs(events) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Commune de Dunieres//Calendrier Unifie//FR',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Calendrier Dunières',
    'X-WR-TIMEZONE:Europe/Paris',
  ];
  events.forEach((evt) => {
    lines.push(...eventToVeventLines(evt));
  });
  lines.push('END:VCALENDAR');
  triggerDownload(lines.join('\r\n') + '\r\n', 'calendrier-dunieres.ics');
}

export function getEventShareUrl(event) {
  if (typeof window !== 'undefined' && window.location.origin.startsWith('http')) {
    const base = window.location.pathname.includes('/Calendrier')
      ? `${window.location.origin}/Calendrier/`
      : `${window.location.origin}${window.location.pathname}`;
    return `${base}?event=${encodeURIComponent(event.id)}`;
  }
  return `${PUBLIC_BASE_URL}?event=${encodeURIComponent(event.id)}`;
}

export function getGlobalIcsUrl() {
  return `${PUBLIC_BASE_URL}calendar.ics`;
}

const RSVP_TOKEN_KEY = 'dunieres_rsvp_token';
const RSVP_NAME_KEY = 'dunieres_rsvp_public_name';
const COUNCIL_MEMBER_NAME_KEY = 'dunieres_council_member_name';

export function getOrCreateClientToken() {
  try {
    let token = localStorage.getItem(RSVP_TOKEN_KEY);
    if (!token || token.length < 8) {
      token = crypto?.randomUUID
        ? crypto.randomUUID()
        : `tok-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
      localStorage.setItem(RSVP_TOKEN_KEY, token);
    }
    return token;
  } catch {
    return `session-${Date.now()}`;
  }
}

export function getSavedPublicName() {
  try {
    return localStorage.getItem(RSVP_NAME_KEY) || '';
  } catch {
    return '';
  }
}

export function savePublicName(name) {
  try {
    localStorage.setItem(RSVP_NAME_KEY, name);
  } catch {
    // Ignore storage errors
  }
}

export function getSavedCouncilMemberName() {
  try {
    return localStorage.getItem(COUNCIL_MEMBER_NAME_KEY) || '';
  } catch {
    return '';
  }
}

export function saveCouncilMemberName(name) {
  try {
    localStorage.setItem(COUNCIL_MEMBER_NAME_KEY, name);
  } catch {
    // Ignore storage errors
  }
}
