import { useState, useRef, useEffect } from 'react';
import { X, Info, Repeat, Lock, Users, Sparkles } from 'lucide-react';
import {
  CATEGORIES,
  PUBLIC_SUBMISSION_CATEGORIES,
  isDefaultParticipativeCategory,
} from '../../lib/constants';
import { useSettings } from '../../hooks/useSettings';
import { useToast } from '../../contexts/ToastContext';
import { useAuth } from '../../contexts/AuthContext';
import {
  format,
  addDays,
  addWeeks,
  addMonths,
  isBefore,
  isEqual,
  parseISO,
} from 'date-fns';

export default function EventFormModal({
  onClose,
  onSubmit,
  onDelete,
  event,
}) {
  const { isAdmin, isMember } = useAuth();
  const { locations } = useSettings();
  const { addToast } = useToast();

  const userChangedEndDate = useRef(false);
  const userToggledRsvp = useRef(Boolean(event));

  const initialCategory =
    event?.category || (isMember ? CATEGORIES[0] : 'Événement Associatif');

  const [formData, setFormData] = useState(() => {
    const initStart = event ? new Date(event.start_time) : new Date();
    const initEnd = event
      ? new Date(event.end_time)
      : new Date(initStart.getTime() + 2 * 60 * 60 * 1000);

    return {
      title: event?.title || '',
      description: event?.description || '',
      location: event?.location || '',
      price: event?.price || '',
      source_url: event?.source_url || '',
      image_url: event?.image_url || '',
      startDate: format(initStart, 'yyyy-MM-dd'),
      startTime: format(initStart, 'HH:mm'),
      endDate: format(initEnd, 'yyyy-MM-dd'),
      endTime: format(initEnd, 'HH:mm'),
      all_day: Boolean(event?.all_day),
      category: initialCategory,
      is_private: Boolean(event?.is_private),
      allow_rsvp:
        event?.allow_rsvp !== undefined
          ? Boolean(event.allow_rsvp)
          : isDefaultParticipativeCategory(initialCategory),
      organizer_name: event?.organizer_name || '',
      organizer_email: event?.organizer_email || '',
      organizer_address: event?.organizer_address || '',
      organizer_website: event?.organizer_website || '',
    };
  });

  const [isRecurring, setIsRecurring] = useState(false);
  const [recurrenceType, setRecurrenceType] = useState('weekly');
  const [recurrenceEndDate, setRecurrenceEndDate] = useState(() => {
    const base = event ? new Date(event.start_time) : new Date();
    return format(addMonths(base, 1), 'yyyy-MM-dd');
  });
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    const finalValue = type === 'checkbox' ? checked : value;
    if (name === 'endDate') userChangedEndDate.current = true;
    if (name === 'allow_rsvp') userToggledRsvp.current = true;

    setFormData((prev) => {
      const updates = { [name]: finalValue };
      if (name === 'startDate') {
        if (!userChangedEndDate.current || prev.startDate === prev.endDate) {
          updates.endDate = finalValue;
        }
      }
      if (name === 'startTime') {
        const [h, m] = finalValue.split(':').map(Number);
        if (!isNaN(h) && !isNaN(m)) {
          const endH = (h + 2) % 24;
          updates.endTime = `${endH.toString().padStart(2, '0')}:${m
            .toString()
            .padStart(2, '0')}`;
        }
      }
      if (name === 'category' && !userToggledRsvp.current) {
        updates.allow_rsvp = isDefaultParticipativeCategory(finalValue);
      }
      return { ...prev, ...updates };
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const startDT = formData.all_day
      ? new Date(`${formData.startDate}T00:00:00`)
      : new Date(`${formData.startDate}T${formData.startTime}:00`);
    const endDT = formData.all_day
      ? new Date(`${formData.endDate}T23:59:59`)
      : new Date(`${formData.endDate}T${formData.endTime}:00`);

    if (endDT <= startDT) {
      addToast(
        'La date/heure de fin doit être après la date/heure de début.',
        'error'
      );
      return;
    }

    const baseEvent = {
      title: formData.title.trim(),
      description: formData.description.trim(),
      location: formData.location.trim(),
      category: formData.category,
      all_day: formData.all_day,
      is_private: isMember ? formData.is_private : false,
      allow_rsvp: isMember
        ? formData.allow_rsvp
        : isDefaultParticipativeCategory(formData.category),
      price: formData.price.trim() || null,
      organizer_name: isMember ? event?.organizer_name || '' : formData.organizer_name,
      organizer_email: isMember ? event?.organizer_email || '' : formData.organizer_email,
      organizer_address: isMember ? event?.organizer_address || '' : formData.organizer_address,
      organizer_website: isMember ? event?.organizer_website || '' : formData.organizer_website,
    };

    if (isAdmin) {
      baseEvent.source_url = formData.source_url.trim() || null;
      baseEvent.image_url = formData.image_url.trim() || null;
    }

    let eventsToSubmit;
    if (isRecurring && !event) {
      eventsToSubmit = [];
      let curStart = parseISO(
        `${formData.startDate}T${formData.all_day ? '00:00' : formData.startTime}:00`
      );
      let curEnd = parseISO(
        `${formData.endDate}T${formData.all_day ? '23:59' : formData.endTime}:00`
      );
      const finalEnd = parseISO(`${recurrenceEndDate}T23:59:59`);
      const groupId = crypto?.randomUUID
        ? crypto.randomUUID()
        : Math.random().toString(36).substring(2);

      while (isBefore(curStart, finalEnd) || isEqual(curStart, finalEnd)) {
        eventsToSubmit.push({
          ...baseEvent,
          start_time: curStart.toISOString(),
          end_time: curEnd.toISOString(),
          recurrence_group_id: groupId,
        });
        if (recurrenceType === 'daily') {
          curStart = addDays(curStart, 1);
          curEnd = addDays(curEnd, 1);
        } else if (recurrenceType === 'weekly') {
          curStart = addWeeks(curStart, 1);
          curEnd = addWeeks(curEnd, 1);
        } else {
          curStart = addMonths(curStart, 1);
          curEnd = addMonths(curEnd, 1);
        }
        if (eventsToSubmit.length > 365) break;
      }
    } else {
      eventsToSubmit = {
        ...baseEvent,
        start_time: startDT.toISOString(),
        end_time: endDT.toISOString(),
      };
    }

    setSubmitting(true);
    try {
      await onSubmit(eventsToSubmit);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = () => {
    if (window.confirm('Êtes-vous sûr de vouloir supprimer cet événement ?')) {
      onDelete(event.id);
    }
  };

  const availableCategories = isMember
    ? CATEGORIES
    : PUBLIC_SUBMISSION_CATEGORIES;

  const timeOptions = [];
  for (let h = 7; h <= 23; h++) {
    const hr = h.toString().padStart(2, '0');
    timeOptions.push(`${hr}:00`, `${hr}:30`);
  }

  return (
    <div
      className="fixed inset-0 bg-slate-900/50 flex items-center justify-center z-50 p-3 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="event-form-title"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-between items-center p-4 sm:p-6 border-b border-slate-200">
          <div>
            <h2 id="event-form-title" className="text-xl sm:text-2xl font-bold text-slate-800">
              {event
                ? "Modifier l'événement"
                : isMember
                  ? 'Créer un événement'
                  : 'Proposer un événement'}
            </h2>
            {event && (event.source_type === 'web_ai' || event.source_type === 'gmail_ai') && (
              <p className="text-xs text-blue-600 flex items-center gap-1 mt-0.5">
                <Sparkles size={12} /> Événement importé par l&apos;IA (toute modification le verrouille contre l&apos;écrasement)
              </p>
            )}
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-full transition-colors"
            aria-label="Fermer"
          >
            <X size={24} aria-hidden="true" />
          </button>
        </div>

        <form
          id="eventForm"
          onSubmit={handleSubmit}
          className="flex-grow overflow-y-auto p-4 sm:p-6 space-y-5 no-scrollbar"
        >
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Titre de l&apos;événement <span className="text-red-500">*</span>
              </label>
              <input
                required
                type="text"
                name="title"
                value={formData.title}
                onChange={handleChange}
                className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                placeholder="Ex: Fête de la musique"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Catégorie <span className="text-red-500">*</span>
                </label>
                <select
                  required
                  name="category"
                  value={formData.category}
                  onChange={handleChange}
                  className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                >
                  {availableCategories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="location-input" className="block text-sm font-medium text-slate-700 mb-1">
                  Lieu
                </label>
                <input
                  id="location-input"
                  type="text"
                  list="locationOptions"
                  name="location"
                  value={formData.location}
                  onChange={handleChange}
                  placeholder="Sélectionner ou saisir un lieu..."
                  className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                />
                <datalist id="locationOptions">
                  {locations.map((loc) => (
                    <option key={loc} value={loc} />
                  ))}
                </datalist>
              </div>
            </div>

            <datalist id="timeOptions">
              {timeOptions.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>

            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="all_day"
                name="all_day"
                checked={formData.all_day}
                onChange={handleChange}
                className="w-4 h-4 text-blue-600 rounded border-slate-300"
              />
              <label htmlFor="all_day" className="text-sm font-medium text-slate-700">
                Événement sur toute la journée (sans horaire fixe)
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-slate-700">
                  Début <span className="text-red-500">*</span>
                </label>
                <div className="flex gap-2">
                  <input
                    required
                    type="date"
                    name="startDate"
                    value={formData.startDate}
                    onChange={handleChange}
                    className="flex-grow px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                  />
                  {!formData.all_day && (
                    <input
                      required
                      type="time"
                      list="timeOptions"
                      name="startTime"
                      value={formData.startTime}
                      onChange={handleChange}
                      className="w-28 px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                    />
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-slate-700">
                  Fin <span className="text-red-500">*</span>
                </label>
                <div className="flex gap-2">
                  <input
                    required
                    type="date"
                    name="endDate"
                    value={formData.endDate}
                    onChange={handleChange}
                    className="flex-grow px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                  />
                  {!formData.all_day && (
                    <input
                      required
                      type="time"
                      list="timeOptions"
                      name="endTime"
                      value={formData.endTime}
                      onChange={handleChange}
                      className="w-28 px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                    />
                  )}
                </div>
              </div>
            </div>

            {!event && (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                <button
                  type="button"
                  onClick={() => setIsRecurring(!isRecurring)}
                  className="flex items-center gap-2 text-blue-600 font-medium text-sm w-full text-left"
                >
                  <Repeat size={17} aria-hidden="true" />
                  {isRecurring ? 'Désactiver la récurrence' : 'Activer la récurrence'}
                </button>
                {isRecurring && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-3 pt-3 border-t border-slate-200">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Répéter
                      </label>
                      <select
                        value={recurrenceType}
                        onChange={(e) => setRecurrenceType(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                      >
                        <option value="daily">Tous les jours</option>
                        <option value="weekly">Toutes les semaines</option>
                        <option value="monthly">Tous les mois</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Jusqu&apos;au
                      </label>
                      <input
                        required
                        type="date"
                        value={recurrenceEndDate}
                        onChange={(e) => setRecurrenceEndDate(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Tarif (optionnel)
                </label>
                <input
                  type="text"
                  name="price"
                  value={formData.price}
                  onChange={handleChange}
                  placeholder="Ex: Gratuit, 8 €..."
                  className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                />
              </div>
              {isAdmin && (
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Lien source (optionnel)
                  </label>
                  <input
                    type="url"
                    name="source_url"
                    value={formData.source_url}
                    onChange={handleChange}
                    placeholder="https://..."
                    className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              )}
            </div>

            {isAdmin && (
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  URL de l&apos;affiche / image (optionnel)
                </label>
                <input
                  type="url"
                  name="image_url"
                  value={formData.image_url}
                  onChange={handleChange}
                  placeholder="https://..."
                  className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                />
              </div>
            )}

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Description
              </label>
              <textarea
                name="description"
                value={formData.description}
                onChange={handleChange}
                rows="3"
                className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                placeholder="Détails de l'événement..."
              />
            </div>

            {isMember && (
              <div className="space-y-2.5 pt-1">
                <div className="flex items-center gap-2.5 bg-orange-50 p-3 rounded-lg border border-orange-200">
                  <input
                    type="checkbox"
                    id="is_private"
                    name="is_private"
                    checked={formData.is_private}
                    onChange={handleChange}
                    className="w-4 h-4 text-orange-600 focus:ring-orange-500 rounded border-orange-300"
                  />
                  <label htmlFor="is_private" className="text-sm font-medium text-orange-900 flex items-center gap-1.5">
                    <Lock size={14} /> Réunion interne (visible uniquement par le Conseil Municipal et l&apos;Admin)
                  </label>
                </div>

                <div className="flex items-center gap-2.5 bg-blue-50 p-3 rounded-lg border border-blue-200">
                  <input
                    type="checkbox"
                    id="allow_rsvp"
                    name="allow_rsvp"
                    checked={formData.allow_rsvp}
                    onChange={handleChange}
                    className="w-4 h-4 text-blue-600 focus:ring-blue-500 rounded border-blue-300"
                  />
                  <label htmlFor="allow_rsvp" className="text-sm font-medium text-blue-900 flex items-center gap-1.5">
                    <Users size={14} /> Permettre aux participants de manifester leur présence
                  </label>
                </div>
              </div>
            )}
          </div>

          {!isMember && (
            <div className="space-y-4 pt-4 border-t border-slate-200">
              <h3 className="text-base font-semibold text-slate-800">
                Informations de l&apos;Organisateur
              </h3>
              <p className="text-xs sm:text-sm text-slate-500 flex items-start gap-2 bg-slate-50 p-3 rounded-lg border border-slate-100">
                <Info size={16} className="text-blue-500 flex-shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  <strong>Confidentialité (RGPD) :</strong> Ces informations sont strictement confidentielles et ne seront jamais affichées publiquement.
                </span>
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Nom / Association <span className="text-red-500">*</span>
                  </label>
                  <input
                    required
                    type="text"
                    name="organizer_name"
                    value={formData.organizer_name}
                    onChange={handleChange}
                    className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Email
                  </label>
                  <input
                    type="email"
                    name="organizer_email"
                    value={formData.organizer_email}
                    onChange={handleChange}
                    className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Adresse
                  </label>
                  <input
                    type="text"
                    name="organizer_address"
                    value={formData.organizer_address}
                    onChange={handleChange}
                    className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Site Web
                  </label>
                  <input
                    type="url"
                    name="organizer_website"
                    value={formData.organizer_website}
                    onChange={handleChange}
                    placeholder="https://"
                    className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>
            </div>
          )}
        </form>

        <div className="p-4 sm:p-6 border-t border-slate-200 bg-slate-50 flex justify-between gap-3">
          {event && isAdmin && onDelete ? (
            <button
              type="button"
              onClick={handleDelete}
              className="px-4 sm:px-5 py-2.5 text-red-600 hover:text-white bg-red-50 hover:bg-red-600 border border-red-200 hover:border-red-600 rounded-lg font-medium transition-colors text-sm"
            >
              Supprimer
            </button>
          ) : (
            <div />
          )}
          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 sm:px-5 py-2.5 text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg font-medium transition-colors text-sm"
            >
              Annuler
            </button>
            <button
              type="submit"
              form="eventForm"
              disabled={submitting}
              className="px-4 sm:px-5 py-2.5 text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg font-medium shadow-sm transition-colors text-sm"
            >
              {submitting
                ? 'Enregistrement...'
                : event
                  ? 'Enregistrer'
                  : isMember
                    ? 'Publier'
                    : 'Soumettre'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
