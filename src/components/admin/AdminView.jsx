import { useState } from 'react';
import { useEvents } from '../../hooks/useEvents';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { useAttendees } from '../../hooks/useAttendees';
import CalendarComponent from '../calendar/CalendarComponent';
import EventFormModal from '../events/EventFormModal';
import EventDetailModal from '../events/EventDetailModal';
import SettingsPanel from './SettingsPanel';
import {
  Check,
  Edit,
  Trash2,
  Calendar,
  List,
  Settings,
  Mail,
  Lock,
  Globe,
  UserPlus,
  MapPin,
  Sparkles,
} from 'lucide-react';
import { getCategoryStyle, isTerritoryEvent } from '../../lib/constants';
import { format } from 'date-fns';
import { fr } from 'date-fns/locale';

export default function AdminView() {
  const { events, loading, updateEvent, deleteEvent, addEvent } = useEvents();
  const { isAdmin, loading: authLoading } = useAuth();
  const { addToast } = useToast();
  const attendeesHook = useAttendees();

  const [activeTab, setActiveTab] = useState('calendar');
  const [selectedEvent, setSelectedEvent] = useState(null);
  const [editingEvent, setEditingEvent] = useState(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [pendingScopeFilter, setPendingScopeFilter] = useState('all'); // 'all' | 'dunieres' | 'territory'
  const [bulkProcessing, setBulkProcessing] = useState(false);

  if (authLoading) {
    return (
      <div className="p-12 text-center text-slate-500 flex flex-col items-center gap-3">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600" />
        Vérification de la session...
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="p-12 text-center text-slate-500 bg-white rounded-2xl border border-slate-200 m-4 shadow-sm">
        <Settings className="mx-auto mb-4 text-slate-300" size={48} />
        <h2 className="text-xl font-bold text-slate-800 mb-2">Accès Restreint</h2>
        <p className="mb-6">
          Cet espace est réservé à l&apos;administrateur.
        </p>
        <button
          onClick={() => {
            window.location.hash = '';
          }}
          className="px-6 py-2 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 transition-colors"
        >
          Retour au calendrier
        </button>
      </div>
    );
  }

  const pendingEvents = events.filter((e) => e.status === 'pending');
  const pendingDunieresCount = pendingEvents.filter((e) => !isTerritoryEvent(e)).length;
  const pendingTerritoryCount = pendingEvents.filter((e) => isTerritoryEvent(e)).length;
  const filteredPendingEvents = pendingEvents.filter((e) => {
    if (pendingScopeFilter === 'dunieres') return !isTerritoryEvent(e);
    if (pendingScopeFilter === 'territory') return isTerritoryEvent(e);
    return true;
  });

  const handleBulkApprove = async () => {
    if (filteredPendingEvents.length === 0) return;
    if (
      !window.confirm(
        `Valider les ${filteredPendingEvents.length} demande(s) affichée(s) ?`
      )
    ) {
      return;
    }
    setBulkProcessing(true);
    try {
      for (const evt of filteredPendingEvents) {
        await updateEvent(evt.id, {
          status: 'approved',
          is_private: Boolean(evt.is_private),
        });
      }
      addToast(
        `${filteredPendingEvents.length} événement(s) validé(s).`,
        'success'
      );
    } catch (err) {
      console.error(err);
      addToast(err.message || 'Erreur lors de la validation groupée.', 'error');
    } finally {
      setBulkProcessing(false);
    }
  };

  const handleBulkDelete = async () => {
    if (filteredPendingEvents.length === 0) return;
    if (
      !window.confirm(
        `Rejeter et supprimer les ${filteredPendingEvents.length} demande(s) affichée(s) ? Les événements IA rejetés ne reviendront plus.`
      )
    ) {
      return;
    }
    setBulkProcessing(true);
    try {
      for (const evt of filteredPendingEvents) {
        await deleteEvent(evt.id);
      }
      addToast(
        `${filteredPendingEvents.length} demande(s) rejetée(s).`,
        'info'
      );
    } catch (err) {
      console.error(err);
      addToast(err.message || 'Erreur lors du rejet groupé.', 'error');
    } finally {
      setBulkProcessing(false);
    }
  };

  const handleApprove = async (event, overridePrivate) => {
    const isPrivate =
      overridePrivate !== undefined ? overridePrivate : Boolean(event.is_private);
    await updateEvent(event.id, { status: 'approved', is_private: isPrivate });
    addToast(
      `Événement validé (${isPrivate ? 'Réunion interne' : 'Public'}).`,
      'success'
    );
  };

  const handleTogglePrivatePending = async (event) => {
    await updateEvent(event.id, { is_private: !event.is_private });
    addToast(
      !event.is_private
        ? 'Classé en réunion interne (privée).'
        : 'Classé en événement public.',
      'info'
    );
  };

  const handleDelete = async (id) => {
    if (window.confirm('Êtes-vous sûr de vouloir supprimer cet événement ?')) {
      await deleteEvent(id);
      addToast('Événement supprimé.', 'info');
    }
  };

  const renderPending = () => {
    if (pendingEvents.length === 0) {
      return (
        <div className="text-center p-12 text-slate-500 bg-white rounded-xl border border-slate-200">
          Aucune demande ni mail IA en attente de validation.
        </div>
      );
    }

    return (
      <div className="space-y-4">
        <div className="bg-white p-3 sm:p-4 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex bg-slate-100 p-0.5 rounded-lg text-xs sm:text-sm w-fit">
            {[
              { id: 'all', label: `Toutes (${pendingEvents.length})` },
              { id: 'dunieres', label: `Dunières (${pendingDunieresCount})` },
              { id: 'territory', label: `Territoire (${pendingTerritoryCount})` },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPendingScopeFilter(opt.id)}
                className={`px-2.5 sm:px-3 py-1 rounded-md font-medium transition-all whitespace-nowrap ${
                  pendingScopeFilter === opt.id
                    ? 'bg-white shadow-sm text-blue-700'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={bulkProcessing || filteredPendingEvents.length === 0}
              onClick={handleBulkApprove}
              className="flex items-center justify-center gap-1.5 px-3 py-1.5 bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white rounded-lg text-xs sm:text-sm font-medium transition-colors"
            >
              <Check size={15} aria-hidden="true" />
              <span>Tout valider ({filteredPendingEvents.length})</span>
            </button>
            <button
              type="button"
              disabled={bulkProcessing || filteredPendingEvents.length === 0}
              onClick={handleBulkDelete}
              className="flex items-center justify-center gap-1.5 px-3 py-1.5 bg-red-100 hover:bg-red-200 disabled:opacity-50 text-red-700 rounded-lg text-xs sm:text-sm font-medium transition-colors"
            >
              <Trash2 size={15} aria-hidden="true" />
              <span>Tout rejeter ({filteredPendingEvents.length})</span>
            </button>
          </div>
        </div>

        {filteredPendingEvents.length === 0 ? (
          <div className="text-center p-10 text-slate-500 bg-white rounded-xl border border-slate-200">
            Aucune demande dans ce périmètre.
          </div>
        ) : (
          filteredPendingEvents.map((event) => {
            const isGmail = event.source_type === 'gmail_ai';
            const isWebAi = event.source_type === 'web_ai';
            const isCalameo =
              event.attachment_type === 'calameo' ||
              event.external_id?.startsWith('calameo_');
            const isTerritory = isTerritoryEvent(event);
            const mailFrom = event.ai_metadata?.mail_from;
            const mailSubject = event.ai_metadata?.mail_subject;

            return (
              <div
                key={event.id}
                className="bg-white p-5 rounded-xl shadow-sm border border-slate-200 flex flex-col md:flex-row gap-4 justify-between items-start md:items-center"
              >
                <div className="flex-grow space-y-2 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    {isGmail ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-semibold rounded-full bg-purple-100 text-purple-800">
                        <Mail size={12} /> Détecté dans Gmail
                      </span>
                    ) : isWebAi ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-semibold rounded-full bg-indigo-100 text-indigo-800">
                        <Sparkles size={12} />{' '}
                        {isCalameo
                          ? 'Agenda Calaméo'
                          : event.source_name || 'Import Web IA'}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-semibold rounded-full bg-blue-100 text-blue-800">
                        <UserPlus size={12} /> Proposition publique
                      </span>
                    )}

                    {isTerritory ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-semibold rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                        <Globe size={11} aria-hidden="true" /> Territoire
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-semibold rounded-full bg-sky-50 text-sky-700 border border-sky-200">
                        <MapPin size={11} aria-hidden="true" /> Dunières
                      </span>
                    )}

                    <span
                      className={`px-2 py-0.5 text-xs font-medium rounded ${getCategoryStyle(
                        event.category
                      )}`}
                    >
                      {event.category}
                    </span>

                  <button
                    type="button"
                    onClick={() => handleTogglePrivatePending(event)}
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-semibold rounded-full border transition-colors ${
                      event.is_private
                        ? 'bg-orange-50 text-orange-800 border-orange-300 hover:bg-orange-100'
                        : 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100'
                    }`}
                    title="Cliquer pour basculer entre Public et Réunion interne"
                  >
                    {event.is_private ? (
                      <>
                        <Lock size={11} /> Interne (Conseil)
                      </>
                    ) : (
                      <>
                        <Globe size={11} /> Public
                      </>
                    )}
                  </button>
                </div>

                <h3 className="font-bold text-lg text-slate-800">{event.title}</h3>

                <p className="text-sm text-slate-600">
                  <strong>Date :</strong>{' '}
                  {format(new Date(event.start_time), "EEEE d MMMM yyyy 'de' HH:mm", {
                    locale: fr,
                  })}{' '}
                  à {format(new Date(event.end_time), 'HH:mm')}
                </p>

                {event.location && (
                  <p className="text-sm text-slate-600">
                    <strong>Lieu :</strong> {event.location}
                  </p>
                )}

                {event.description && (
                  <p className="text-sm text-slate-600 line-clamp-2">
                    {event.description}
                  </p>
                )}

                {isGmail && (mailFrom || mailSubject) && (
                  <div className="text-xs text-purple-900 bg-purple-50 border border-purple-100 rounded-lg px-3 py-2">
                    {mailFrom && (
                      <div>
                        <strong>Expéditeur :</strong> {mailFrom}
                      </div>
                    )}
                    {mailSubject && (
                      <div>
                        <strong>Objet du mail :</strong> {mailSubject}
                      </div>
                    )}
                  </div>
                )}

                {!isGmail && event.organizer_name && (
                  <p className="text-sm text-slate-600">
                    <strong>Organisateur :</strong> {event.organizer_name}{' '}
                    {event.organizer_email && `(${event.organizer_email})`}
                  </p>
                )}
              </div>

              <div className="flex flex-row md:flex-col gap-2 w-full md:w-auto flex-shrink-0">
                <button
                  onClick={() => handleApprove(event)}
                  className="flex-1 md:flex-none flex items-center justify-center gap-2 px-4 py-2 bg-green-600 hover:bg-green-700 text-white rounded-lg text-sm font-medium transition-colors"
                  aria-label={`Valider ${event.title}`}
                >
                  <Check size={17} aria-hidden="true" />
                  <span>Valider</span>
                </button>
                <button
                  onClick={() => setEditingEvent(event)}
                  className="flex-1 md:flex-none flex items-center justify-center gap-2 px-4 py-2 bg-blue-100 text-blue-700 hover:bg-blue-200 rounded-lg text-sm font-medium transition-colors"
                  aria-label={`Modifier ${event.title}`}
                >
                  <Edit size={17} aria-hidden="true" />
                  <span>Modifier</span>
                </button>
                <button
                  onClick={() => handleDelete(event.id)}
                  className="flex-1 md:flex-none flex items-center justify-center gap-2 px-4 py-2 bg-red-100 text-red-700 hover:bg-red-200 rounded-lg text-sm font-medium transition-colors"
                  aria-label={`Rejeter ${event.title}`}
                >
                  <Trash2 size={17} aria-hidden="true" />
                  <span>Rejeter</span>
                </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    );
  };

  const activeSelectedEvent = selectedEvent
    ? events.find((e) => e.id === selectedEvent.id) || selectedEvent
    : null;

  return (
    <div className="min-h-[calc(100vh-110px)] sm:min-h-[calc(100vh-125px)] flex flex-col gap-3 sm:gap-5">
      {/* Navigation Admin */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center w-full gap-3">
        <div
          className="flex gap-1 sm:gap-2 p-1 bg-slate-200 rounded-lg w-fit overflow-x-auto max-w-full"
          role="tablist"
          aria-label="Navigation admin"
        >
          <button
            role="tab"
            aria-selected={activeTab === 'pending'}
            onClick={() => setActiveTab('pending')}
            className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-1.5 sm:py-2 rounded-md font-medium text-xs sm:text-sm transition-all whitespace-nowrap ${
              activeTab === 'pending'
                ? 'bg-white shadow-sm text-blue-600'
                : 'text-slate-600 hover:text-slate-800'
            }`}
          >
            <List size={16} aria-hidden="true" />
            Demandes
            {pendingEvents.length > 0 && (
              <span className="bg-red-500 text-white text-[10px] sm:text-xs px-1.5 py-0.5 rounded-full">
                {pendingEvents.length}
              </span>
            )}
          </button>

          <button
            role="tab"
            aria-selected={activeTab === 'calendar'}
            onClick={() => setActiveTab('calendar')}
            className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-1.5 sm:py-2 rounded-md font-medium text-xs sm:text-sm transition-all whitespace-nowrap ${
              activeTab === 'calendar'
                ? 'bg-white shadow-sm text-blue-600'
                : 'text-slate-600 hover:text-slate-800'
            }`}
          >
            <Calendar size={16} aria-hidden="true" />
            Calendrier
          </button>

          <button
            role="tab"
            aria-selected={activeTab === 'settings'}
            onClick={() => setActiveTab('settings')}
            className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-1.5 sm:py-2 rounded-md font-medium text-xs sm:text-sm transition-all whitespace-nowrap ${
              activeTab === 'settings'
                ? 'bg-white shadow-sm text-blue-600'
                : 'text-slate-600 hover:text-slate-800'
            }`}
          >
            <Settings size={16} aria-hidden="true" />
            Paramètres
          </button>
        </div>

        {activeTab === 'calendar' && (
          <button
            onClick={() => {
              setEditingEvent(null);
              setIsFormOpen(true);
            }}
            className="flex-shrink-0 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg shadow text-sm font-medium transition-colors flex items-center gap-2"
          >
            + Nouvel événement
          </button>
        )}
      </div>

      {/* Contenu principal */}
      <div className="flex-grow overflow-hidden flex flex-col min-h-0" role="tabpanel">
        {activeTab === 'pending' && (
          <div className="flex-grow overflow-y-auto no-scrollbar pb-10">
            <h2 className="text-xl sm:text-2xl font-bold text-slate-800 mb-4">
              Événements &amp; Mails en attente de validation
            </h2>
            {loading ? (
              <div className="text-center p-10 text-slate-500">Chargement...</div>
            ) : (
              renderPending()
            )}
          </div>
        )}

        {activeTab === 'calendar' && (
          <div className="flex-grow flex flex-col bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden relative min-h-0">
            <CalendarComponent
              events={events}
              isAdmin={true}
              isMember={true}
              publicCountsMap={attendeesHook.publicCountsMap}
              onEventClick={(evt) => setSelectedEvent(evt)}
            />
          </div>
        )}

        {activeTab === 'settings' && <SettingsPanel />}
      </div>

      {/* Modale de détail (pour consulter/gérer les présences + modifier) */}
      {activeSelectedEvent && (
        <EventDetailModal
          event={activeSelectedEvent}
          attendeesHook={attendeesHook}
          onClose={() => setSelectedEvent(null)}
          onEdit={(evt) => {
            setSelectedEvent(null);
            setEditingEvent(evt);
          }}
        />
      )}

      {/* Formulaire de création / modification */}
      {(isFormOpen || editingEvent) && (
        <EventFormModal
          event={editingEvent}
          onClose={() => {
            setIsFormOpen(false);
            setEditingEvent(null);
          }}
          onDelete={async (id) => {
            await deleteEvent(id);
            setIsFormOpen(false);
            setEditingEvent(null);
            addToast('Événement supprimé.', 'info');
          }}
          onSubmit={async (data) => {
            try {
              if (editingEvent) {
                await updateEvent(editingEvent.id, data);
                addToast('Événement modifié avec succès.', 'success');
              } else {
                const list = Array.isArray(data) ? data : [data];
                const payload = list.map((item) => ({
                  ...item,
                  status: 'approved',
                }));
                await addEvent(
                  payload.length === 1 && !Array.isArray(data) ? payload[0] : payload
                );
                addToast('Événement créé avec succès.', 'success');
              }
              setIsFormOpen(false);
              setEditingEvent(null);
            } catch (err) {
              console.error(err);
              addToast(err.message || "Erreur lors de l'enregistrement.", 'error');
            }
          }}
        />
      )}
    </div>
  );
}
