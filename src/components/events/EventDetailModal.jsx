import { useEffect } from 'react';
import {
  X,
  MapPin,
  Calendar,
  Lock,
  ExternalLink,
  FileText,
  Share2,
  Download,
  CalendarPlus,
  Edit,
  Euro,
  Clock,
} from 'lucide-react';
import { format } from 'date-fns';
import { fr } from 'date-fns/locale';
import { getCategoryStyle, SOURCE_TYPE_LABELS } from '../../lib/constants';
import {
  buildGoogleCalendarUrl,
  downloadEventIcs,
  getEventShareUrl,
} from '../../lib/calendarExport';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import RsvpSection from './RsvpSection';

export default function EventDetailModal({
  event,
  onClose,
  onEdit,
  attendeesHook,
}) {
  const { isAdmin, isCouncil } = useAuth();
  const { addToast } = useToast();

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  if (!event) return null;

  const start = new Date(event.start_time);
  const end = new Date(event.end_time);
  const categoryClass = getCategoryStyle(event.category);
  const startDay = format(start, 'yyyy-MM-dd');
  const endDay = format(end, 'yyyy-MM-dd');
  const isMultiDay = startDay !== endDay;

  const canEdit =
    isAdmin || (isCouncil && event.created_by_role === 'council');

  const additionalSlots = Array.isArray(event.ai_metadata?.additional_slots)
    ? event.ai_metadata.additional_slots
    : [];

  const handleShare = async () => {
    const shareUrl = getEventShareUrl(event);
    if (navigator.share) {
      try {
        await navigator.share({
          title: event.title,
          text: `${event.title} — Calendrier Dunières`,
          url: shareUrl,
        });
        return;
      } catch {
        // Fallback clipboard
      }
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      addToast('Lien direct de l’événement copié !', 'success');
    } catch {
      addToast(shareUrl, 'info');
    }
  };

  const sourceBadge =
    event.source_name ||
    SOURCE_TYPE_LABELS[event.source_type] ||
    null;

  return (
    <div
      className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center z-50 p-3 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="event-detail-title"
    >
      <div
        className="bg-white rounded-2xl shadow-xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header coloré */}
        <div className={`p-5 sm:p-6 ${categoryClass} flex-shrink-0`}>
          <div className="flex justify-between items-start gap-3">
            <div className="flex-grow min-w-0">
              <div className="flex flex-wrap items-center gap-2 mb-2.5">
                <span className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-white/20 backdrop-blur">
                  {event.category}
                </span>
                {event.is_private && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-black/25 backdrop-blur">
                    <Lock size={11} /> Réunion interne
                  </span>
                )}
                {sourceBadge && (
                  <span className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-white/15">
                    {sourceBadge}
                  </span>
                )}
                {event.status === 'pending' && (
                  <span className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-400 text-slate-950">
                    En attente de validation
                  </span>
                )}
              </div>
              <h2 id="event-detail-title" className="text-xl sm:text-2xl font-bold leading-tight">
                {event.title}
              </h2>
            </div>

            <button
              onClick={onClose}
              className="p-1.5 rounded-full bg-white/20 hover:bg-white/30 transition-colors flex-shrink-0"
              aria-label="Fermer"
            >
              <X size={20} aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Corps scrollable */}
        <div className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-grow">
          {event.image_url && (
            <div className="rounded-xl overflow-hidden border border-slate-200 bg-slate-50 max-h-60 flex items-center justify-center">
              <img
                src={event.image_url}
                alt={event.title}
                className="w-full max-h-60 object-cover"
                loading="lazy"
              />
            </div>
          )}

          {/* Date & Heure */}
          <div className="flex items-start gap-3">
            <div className="p-2 bg-blue-50 rounded-lg flex-shrink-0">
              <Calendar size={20} className="text-blue-600" aria-hidden="true" />
            </div>
            <div>
              <p className="font-semibold text-slate-800 capitalize">
                {format(start, 'EEEE d MMMM yyyy', { locale: fr })}
              </p>
              {event.all_day ? (
                <p className="text-sm text-slate-500">
                  {isMultiDay
                    ? `Du ${format(start, 'd MMMM', { locale: fr })} au ${format(
                        end,
                        'd MMMM yyyy',
                        { locale: fr }
                      )} (Toute la journée)`
                    : 'Toute la journée'}
                </p>
              ) : isMultiDay ? (
                <p className="text-sm text-slate-500">
                  De {format(start, 'HH:mm')} →{' '}
                  {format(end, 'EEEE d MMMM yyyy', { locale: fr })} à{' '}
                  {format(end, 'HH:mm')}
                </p>
              ) : (
                <p className="text-sm text-slate-500">
                  {format(start, 'HH:mm')} — {format(end, 'HH:mm')}
                </p>
              )}

              {additionalSlots.length > 0 && (
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-slate-500 inline-flex items-center gap-1">
                    <Clock size={12} /> Autres créneaux :
                  </span>
                  {additionalSlots.map((slot) => (
                    <span
                      key={slot}
                      className="text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-medium"
                    >
                      {slot}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Lieu */}
          {event.location && (
            <div className="flex items-start gap-3">
              <div className="p-2 bg-emerald-50 rounded-lg flex-shrink-0">
                <MapPin size={20} className="text-emerald-600" aria-hidden="true" />
              </div>
              <div>
                <p className="font-semibold text-slate-800">Lieu</p>
                <p className="text-sm text-slate-600">{event.location}</p>
              </div>
            </div>
          )}

          {/* Tarif */}
          {event.price && (
            <div className="flex items-start gap-3">
              <div className="p-2 bg-amber-50 rounded-lg flex-shrink-0">
                <Euro size={20} className="text-amber-600" aria-hidden="true" />
              </div>
              <div>
                <p className="font-semibold text-slate-800">Tarif</p>
                <p className="text-sm text-slate-600">{event.price}</p>
              </div>
            </div>
          )}

          {/* Description */}
          {event.description && (
            <div className="pt-3 border-t border-slate-100">
              <h3 className="text-sm font-semibold text-slate-700 mb-1.5">
                Détails
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed whitespace-pre-line">
                {event.description}
              </p>
            </div>
          )}

          {/* Liens externes / Pièce jointe */}
          {(event.attachment_url || event.source_url) && (
            <div className="flex flex-wrap gap-2 pt-2">
              {event.attachment_url && (
                <a
                  href={event.attachment_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 transition-colors"
                >
                  <FileText size={14} />
                  {event.attachment_type === 'calameo'
                    ? 'Consulter la brochure Calaméo'
                    : 'Consulter le document PDF'}
                </a>
              )}
              {event.source_url && (
                <a
                  href={event.source_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200 transition-colors"
                >
                  <ExternalLink size={14} />
                  Voir la source officielle
                </a>
              )}
            </div>
          )}

          {/* Barre d'export & partage */}
          <div className="pt-3 border-t border-slate-100 flex flex-wrap gap-2">
            <a
              href={buildGoogleCalendarUrl(event)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-blue-50 text-blue-700 hover:bg-blue-100 transition-colors"
            >
              <CalendarPlus size={14} />
              + Google Calendar
            </a>
            <button
              type="button"
              onClick={() => downloadEventIcs(event)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-100 text-slate-700 hover:bg-slate-200 transition-colors"
            >
              <Download size={14} />
              Fichier .ics
            </button>
            <button
              type="button"
              onClick={handleShare}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-100 text-slate-700 hover:bg-slate-200 transition-colors"
            >
              <Share2 size={14} />
              Partager
            </button>
          </div>

          {/* Section Inscriptions / Présences */}
          {event.allow_rsvp !== false && event.status === 'approved' && attendeesHook && (
            <RsvpSection key={event.id} event={event} attendeesHook={attendeesHook} />
          )}
        </div>

        {/* Footer */}
        <div className="px-5 sm:px-6 py-4 border-t border-slate-100 bg-slate-50 flex items-center justify-between gap-3 flex-shrink-0">
          {canEdit && onEdit ? (
            <button
              type="button"
              onClick={() => onEdit(event)}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-medium text-sm transition-colors flex items-center gap-1.5"
            >
              <Edit size={16} />
              Modifier
            </button>
          ) : (
            <div />
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 rounded-xl font-medium text-sm transition-colors"
          >
            Fermer
          </button>
        </div>
      </div>
    </div>
  );
}
