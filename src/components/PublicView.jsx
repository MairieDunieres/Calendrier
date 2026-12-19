import { useState, useMemo } from 'react';
import CalendarComponent from './calendar/CalendarComponent';
import EventFormModal from './events/EventFormModal';
import EventDetailModal from './events/EventDetailModal';
import { Plus } from 'lucide-react';
import { useEvents } from '../hooks/useEvents';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { useAttendees } from '../hooks/useAttendees';

export default function PublicView() {
  const { events, loading, addEvent, updateEvent } = useEvents();
  const { isAdmin, isCouncil, isMember } = useAuth();
  const { addToast } = useToast();
  const attendeesHook = useAttendees();

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState(null);
  const [selectedEvent, setSelectedEvent] = useState(null);
  const [deepLinkDismissed, setDeepLinkDismissed] = useState(false);
  const [initialTargetId] = useState(() =>
    new URLSearchParams(window.location.search).get('event')
  );

  // Événements visibles :
  // - Tout public (ou Admin en aperçu #public) : approuvés et non privés
  // - Conseil municipal : tous les événements approuvés (publics + privés)
  const visibleEvents = useMemo(() => {
    if (isCouncil) {
      return events.filter((e) => e.status === 'approved');
    }
    if (isAdmin && window.location.hash === '#public') {
      return events.filter((e) => e.status === 'approved' && !e.is_private);
    }
    if (isMember) {
      return events.filter((e) => e.status === 'approved');
    }
    return events.filter((e) => e.status === 'approved' && !e.is_private);
  }, [events, isCouncil, isAdmin, isMember]);

  // Résolution du deep-link ?event=<id>
  const deepLinkedEvent = useMemo(() => {
    if (deepLinkDismissed || loading || !initialTargetId) return null;
    return (
      visibleEvents.find((e) => String(e.id) === initialTargetId) || null
    );
  }, [deepLinkDismissed, loading, visibleEvents, initialTargetId]);

  const rawSelected = selectedEvent || deepLinkedEvent;
  const activeSelectedEvent = rawSelected
    ? events.find((e) => e.id === rawSelected.id) || rawSelected
    : null;

  return (
    <div className="relative min-h-[calc(100vh-110px)] sm:min-h-[calc(100vh-125px)] flex flex-col">
      <div className="flex-grow bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden flex flex-col min-h-0">
        {loading ? (
          <div className="flex-grow flex items-center justify-center">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600" />
          </div>
        ) : (
          <CalendarComponent
            events={visibleEvents}
            isAdmin={isAdmin}
            isMember={isMember}
            publicCountsMap={attendeesHook.publicCountsMap}
            onEventClick={(evt) => setSelectedEvent(evt)}
          />
        )}
      </div>

      {/* Bouton + : Proposer un événement (public) ou Créer un événement (conseil/admin) */}
      <button
        onClick={() => {
          setEditingEvent(null);
          setIsFormOpen(true);
        }}
        className="fixed bottom-5 right-5 sm:bottom-6 sm:right-6 h-12 sm:h-14 px-4 sm:px-0 sm:w-14 bg-blue-600 hover:bg-blue-700 text-white rounded-full shadow-lg hover:shadow-xl transition-all flex items-center justify-center gap-2 z-30"
        title={isMember ? 'Créer un événement' : 'Proposer un événement'}
        aria-label={isMember ? 'Créer un événement' : 'Proposer un événement'}
      >
        <Plus size={24} aria-hidden="true" />
        <span className="sm:hidden text-xs font-semibold pr-1">
          {isMember ? 'Créer' : 'Proposer'}
        </span>
      </button>

      {/* Modale fiche événement + RSVP */}
      {activeSelectedEvent && (
        <EventDetailModal
          event={activeSelectedEvent}
          attendeesHook={attendeesHook}
          onClose={() => {
            setSelectedEvent(null);
            setDeepLinkDismissed(true);
          }}
          onEdit={(evt) => {
            setSelectedEvent(null);
            setDeepLinkDismissed(true);
            setEditingEvent(evt);
          }}
        />
      )}

      {/* Modale création / édition */}
      {(isFormOpen || editingEvent) && (
        <EventFormModal
          event={editingEvent}
          onClose={() => {
            setIsFormOpen(false);
            setEditingEvent(null);
          }}
          onSubmit={async (data) => {
            try {
              if (editingEvent) {
                await updateEvent(editingEvent.id, data);
                addToast('Événement modifié avec succès.', 'success');
              } else if (isMember) {
                const list = Array.isArray(data) ? data : [data];
                const payload = list.map((item) => ({
                  ...item,
                  status: 'approved',
                }));
                await addEvent(payload.length === 1 && !Array.isArray(data) ? payload[0] : payload);
                addToast('Événement publié sur le calendrier !', 'success');
              } else {
                const list = Array.isArray(data) ? data : [data];
                const payload = list.map((item) => ({
                  ...item,
                  status: 'pending',
                  is_private: false,
                }));
                await addEvent(payload.length === 1 && !Array.isArray(data) ? payload[0] : payload);
                addToast(
                  'Votre proposition a été soumise ! Elle sera visible après validation par la mairie.',
                  'success'
                );
              }
              setIsFormOpen(false);
              setEditingEvent(null);
            } catch (err) {
              console.error(err);
              addToast(
                err.message || "Erreur lors de l'enregistrement. Vérifiez vos droits et informations.",
                'error'
              );
            }
          }}
        />
      )}
    </div>
  );
}
