import { useState, useEffect, useCallback } from 'react';
import {
  Users,
  CheckCircle2,
  HelpCircle,
  XCircle,
  Trash2,
  UserCheck,
  Edit3,
  MessageSquare,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useSettings } from '../../hooks/useSettings';
import { useToast } from '../../contexts/ToastContext';
import {
  getSavedPublicName,
  getSavedCouncilMemberName,
  saveCouncilMemberName,
} from '../../lib/calendarExport';

const COUNCIL_STATUSES = [
  {
    id: 'present',
    label: 'Présent',
    icon: CheckCircle2,
    activeClass: 'bg-emerald-600 text-white border-emerald-600',
    badgeClass: 'bg-emerald-100 text-emerald-800',
  },
  {
    id: 'maybe',
    label: 'Incertain',
    icon: HelpCircle,
    activeClass: 'bg-amber-500 text-white border-amber-500',
    badgeClass: 'bg-amber-100 text-amber-800',
  },
  {
    id: 'absent',
    label: 'Absent (excusé)',
    icon: XCircle,
    activeClass: 'bg-rose-600 text-white border-rose-600',
    badgeClass: 'bg-rose-100 text-rose-800',
  },
];

export default function RsvpSection({ event, attendeesHook }) {
  const { isAdmin, isMember } = useAuth();
  const { councilMembers } = useSettings();
  const { addToast } = useToast();

  const {
    rsvpReady,
    publicCountsMap,
    myPublicRsvpsMap,
    submitPublicRsvp,
    cancelPublicRsvp,
    fetchEventAttendees,
    upsertCouncilRsvp,
    deleteCouncilRsvp,
    deleteAttendee,
  } = attendeesHook;

  const eventId = event.id;
  const existingPublicRsvp = myPublicRsvpsMap[eventId] || null;

  const [publicName, setPublicName] = useState(
    () => existingPublicRsvp?.display_name || getSavedPublicName()
  );
  const [guestsCount, setGuestsCount] = useState(
    () => existingPublicRsvp?.guests_count || 1
  );
  const [isEditingPublic, setIsEditingPublic] = useState(
    () => !existingPublicRsvp
  );
  const [savingPublic, setSavingPublic] = useState(false);

  const [attendees, setAttendees] = useState([]);
  const [loadingAttendees, setLoadingAttendees] = useState(false);
  const [selectedMemberName, setSelectedMemberName] = useState(() =>
    getSavedCouncilMemberName()
  );
  const [customMemberName, setCustomMemberName] = useState('');
  const [councilStatusOverride, setCouncilStatusOverride] = useState(null);
  const [councilCommentOverride, setCouncilCommentOverride] = useState(null);
  const [savingCouncil, setSavingCouncil] = useState(false);

  const reloadAttendees = useCallback(async () => {
    if (!isMember || !eventId) return;
    setLoadingAttendees(true);
    try {
      const list = await fetchEventAttendees(eventId);
      setAttendees(list);
    } catch (err) {
      console.warn('Could not load event attendees:', err.message);
      setAttendees([]);
    } finally {
      setLoadingAttendees(false);
    }
  }, [isMember, eventId, fetchEventAttendees]);

  useEffect(() => {
    if (!isMember || !eventId) return;
    let active = true;
    fetchEventAttendees(eventId)
      .then((list) => {
        if (active) setAttendees(list);
      })
      .catch(() => {
        if (active) setAttendees([]);
      });
    return () => {
      active = false;
    };
  }, [isMember, eventId, fetchEventAttendees]);

  const effectiveSelectedMember =
    selectedMemberName || (councilMembers.length > 0 ? councilMembers[0] : '__custom__');

  const activeCouncilName =
    effectiveSelectedMember === '__custom__' ? customMemberName : effectiveSelectedMember;

  const myCouncilEntry = activeCouncilName
    ? attendees.find(
        (a) =>
          a.attendee_type === 'council' &&
          a.display_name.trim().toLowerCase() === activeCouncilName.trim().toLowerCase()
      )
    : null;

  const councilStatus = councilStatusOverride ?? myCouncilEntry?.status ?? 'present';
  const councilComment = councilCommentOverride ?? myCouncilEntry?.comment ?? '';

  const handleSelectMemberChange = (nextVal) => {
    setSelectedMemberName(nextVal);
    setCouncilStatusOverride(null);
    setCouncilCommentOverride(null);
  };

  const handlePublicSubmit = async (e) => {
    e.preventDefault();
    if (!rsvpReady) {
      addToast('La base de données des inscriptions nécessite la migration SQL v2.', 'error');
      return;
    }
    if (publicName.trim().length < 2) {
      addToast('Veuillez saisir votre prénom (au moins 2 caractères).', 'error');
      return;
    }
    setSavingPublic(true);
    try {
      await submitPublicRsvp(eventId, publicName, guestsCount);
      setIsEditingPublic(false);
      addToast('Votre présence a bien été enregistrée !', 'success');
    } catch (err) {
      addToast(err.message || "Erreur lors de l'enregistrement.", 'error');
    } finally {
      setSavingPublic(false);
    }
  };

  const handlePublicCancel = async () => {
    setSavingPublic(true);
    try {
      await cancelPublicRsvp(eventId);
      setIsEditingPublic(true);
      addToast('Votre inscription a été annulée.', 'info');
    } catch (err) {
      addToast(err.message || "Erreur lors de l'annulation.", 'error');
    } finally {
      setSavingPublic(false);
    }
  };

  const handleCouncilSave = async (e) => {
    e.preventDefault();
    if (!rsvpReady) {
      addToast('La base de données des inscriptions nécessite la migration SQL v2.', 'error');
      return;
    }
    const nameToUse = activeCouncilName.trim();
    if (nameToUse.length < 2) {
      addToast('Veuillez sélectionner ou saisir votre prénom.', 'error');
      return;
    }
    setSavingCouncil(true);
    try {
      await upsertCouncilRsvp(eventId, nameToUse, councilStatus, councilComment);
      if (effectiveSelectedMember !== '__custom__') {
        saveCouncilMemberName(nameToUse);
      }
      setCouncilStatusOverride(null);
      setCouncilCommentOverride(null);
      await reloadAttendees();
      addToast('Présence enregistrée pour le conseil.', 'success');
    } catch (err) {
      addToast(err.message || "Erreur lors de l'enregistrement.", 'error');
    } finally {
      setSavingCouncil(false);
    }
  };

  const handleRemoveAttendee = async (attendee) => {
    try {
      if (attendee.attendee_type === 'council' && !isAdmin) {
        await deleteCouncilRsvp(attendee.id);
      } else {
        await deleteAttendee(attendee.id);
      }
      await reloadAttendees();
      addToast('Réponse supprimée.', 'info');
    } catch (err) {
      addToast(err.message || 'Impossible de supprimer cette entrée.', 'error');
    }
  };

  const publicTotalCount = publicCountsMap[eventId] || 0;
  const councilList = attendees.filter((a) => a.attendee_type === 'council');
  const publicList = attendees.filter((a) => a.attendee_type === 'public');

  const councilStats = {
    present: councilList.filter((a) => a.status === 'present').length,
    maybe: councilList.filter((a) => a.status === 'maybe').length,
    absent: councilList.filter((a) => a.status === 'absent').length,
  };

  if (!isMember) {
    return (
      <div className="pt-4 border-t border-slate-100 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
            <Users size={16} className="text-blue-600" aria-hidden="true" />
            Participation citoyenne
          </h3>
          <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-100">
            {publicTotalCount} participant{publicTotalCount > 1 ? 's' : ''} annoncé{publicTotalCount > 1 ? 's' : ''}
          </span>
        </div>

        {existingPublicRsvp && !isEditingPublic ? (
          <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-sm text-emerald-900">
              <div className="font-semibold flex items-center gap-1.5">
                <UserCheck size={16} className="text-emerald-600" />
                Vous êtes inscrit(e) : {existingPublicRsvp.display_name}
              </div>
              <div className="text-xs text-emerald-700 mt-0.5">
                Nombre de personnes : {existingPublicRsvp.guests_count}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setPublicName(existingPublicRsvp.display_name);
                  setGuestsCount(existingPublicRsvp.guests_count);
                  setIsEditingPublic(true);
                }}
                className="px-3 py-1.5 text-xs font-medium bg-white border border-emerald-200 text-emerald-800 rounded-lg hover:bg-emerald-100 transition-colors flex items-center gap-1"
              >
                <Edit3 size={13} /> Modifier
              </button>
              <button
                type="button"
                disabled={savingPublic}
                onClick={handlePublicCancel}
                className="px-3 py-1.5 text-xs font-medium bg-white border border-rose-200 text-rose-700 rounded-lg hover:bg-rose-50 transition-colors"
              >
                Annuler
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handlePublicSubmit} className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Prénom + initiale (ex: Marie D.)
                </label>
                <input
                  type="text"
                  required
                  maxLength={60}
                  value={publicName}
                  onChange={(e) => setPublicName(e.target.value)}
                  placeholder="Ex: Thomas L."
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Personnes
                </label>
                <select
                  value={guestsCount}
                  onChange={(e) => setGuestsCount(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                >
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                    <option key={n} value={n}>
                      {n} pers.
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] text-slate-500">
                Seul le compteur total est visible publiquement.
              </p>
              <div className="flex items-center gap-2">
                {existingPublicRsvp && (
                  <button
                    type="button"
                    onClick={() => setIsEditingPublic(false)}
                    className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-200 rounded-lg"
                  >
                    Annuler
                  </button>
                )}
                <button
                  type="submit"
                  disabled={savingPublic}
                  className="px-4 py-2 text-xs sm:text-sm font-semibold bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white rounded-lg transition-colors whitespace-nowrap"
                >
                  {savingPublic ? 'Enregistrement...' : 'Je serai présent(e)'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    );
  }

  return (
    <div className="pt-4 border-t border-slate-200 space-y-4">
      {/* Bloc 1 : Ma présence (Élu) */}
      <div className="bg-indigo-50/70 border border-indigo-200 rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-indigo-950 flex items-center gap-2">
            <UserCheck size={16} className="text-indigo-600" />
            Ma présence (Élu / Conseil)
          </h3>
          {myCouncilEntry && (
            <button
              type="button"
              onClick={() => handleRemoveAttendee(myCouncilEntry)}
              className="text-xs text-rose-600 hover:text-rose-800 font-medium underline"
            >
              Retirer ma réponse
            </button>
          )}
        </div>

        <form onSubmit={handleCouncilSave} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-medium text-indigo-900 mb-1">
                Nom de l&apos;élu
              </label>
              {councilMembers.length > 0 ? (
                <select
                  value={effectiveSelectedMember}
                  onChange={(e) => handleSelectMemberChange(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-indigo-200 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none"
                >
                  {councilMembers.map((member) => (
                    <option key={member} value={member}>
                      {member}
                    </option>
                  ))}
                  <option value="__custom__">Autre nom...</option>
                </select>
              ) : (
                <input
                  type="text"
                  value={customMemberName}
                  onChange={(e) => setCustomMemberName(e.target.value)}
                  placeholder="Prénom et Nom..."
                  className="w-full px-3 py-2 text-sm bg-white border border-indigo-200 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              )}
            </div>

            {councilMembers.length > 0 && effectiveSelectedMember === '__custom__' && (
              <div>
                <label className="block text-xs font-medium text-indigo-900 mb-1">
                  Saisir votre nom
                </label>
                <input
                  type="text"
                  value={customMemberName}
                  onChange={(e) => setCustomMemberName(e.target.value)}
                  placeholder="Prénom et Nom..."
                  className="w-full px-3 py-2 text-sm bg-white border border-indigo-200 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2">
            {COUNCIL_STATUSES.map((st) => {
              const Icon = st.icon;
              const active = councilStatus === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setCouncilStatusOverride(st.id)}
                  className={`py-2 px-2 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1 transition-all ${
                    active
                      ? st.activeClass
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <Icon size={14} aria-hidden="true" />
                  <span className="truncate">{st.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-grow">
              <MessageSquare
                size={14}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                type="text"
                maxLength={120}
                value={councilComment}
                onChange={(e) => setCouncilCommentOverride(e.target.value)}
                placeholder="Commentaire optionnel (ex: J'arrive à 19h15, Pouvoir à...)"
                className="w-full pl-8 pr-3 py-2 text-xs sm:text-sm bg-white border border-indigo-200 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={savingCouncil}
              className="px-4 py-2 text-xs sm:text-sm font-semibold bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white rounded-lg transition-colors whitespace-nowrap"
            >
              {savingCouncil ? 'Enregistrement...' : 'Valider ma présence'}
            </button>
          </div>
        </form>
      </div>

      {/* Bloc 2 : Présences du Conseil Municipal */}
      <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600">
            Réponses du Conseil Municipal
          </h4>
          <div className="flex items-center gap-1.5 text-[11px] font-semibold">
            <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
              {councilStats.present} présent{councilStats.present > 1 ? 's' : ''}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
              {councilStats.maybe} incertain{councilStats.maybe > 1 ? 's' : ''}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800">
              {councilStats.absent} absent{councilStats.absent > 1 ? 's' : ''}
            </span>
          </div>
        </div>

        {loadingAttendees ? (
          <p className="text-xs text-slate-500">Chargement des présences...</p>
        ) : councilList.length === 0 ? (
          <p className="text-xs text-slate-500 italic">
            Aucun élu n&apos;a encore renseigné sa présence.
          </p>
        ) : (
          <ul className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
            {councilList.map((att) => {
              const cfg =
                COUNCIL_STATUSES.find((s) => s.id === att.status) || COUNCIL_STATUSES[0];
              return (
                <li
                  key={att.id}
                  className="flex items-center justify-between gap-2 bg-white px-3 py-1.5 rounded-lg border border-slate-200 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-semibold text-slate-800">{att.display_name}</span>
                    {att.comment && (
                      <span className="text-slate-500 ml-2 italic">— {att.comment}</span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    <span className={`px-2 py-0.5 rounded-full font-semibold ${cfg.badgeClass}`}>
                      {cfg.label}
                    </span>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => handleRemoveAttendee(att)}
                        className="p-1 text-slate-400 hover:text-red-600"
                        title="Supprimer cette réponse"
                        aria-label={`Supprimer ${att.display_name}`}
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Bloc 3 : Inscriptions Citoyens */}
      {!event.is_private && (
        <div className="bg-blue-50/60 border border-blue-200 rounded-xl p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold uppercase tracking-wider text-blue-900">
              Inscriptions Citoyens (réservé Élus &amp; Admin)
            </h4>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-blue-100 text-blue-800">
              {publicTotalCount} personne{publicTotalCount > 1 ? 's' : ''}
            </span>
          </div>

          {publicList.length === 0 ? (
            <p className="text-xs text-slate-500 italic">
              Aucune inscription citoyenne pour le moment.
            </p>
          ) : (
            <ul className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
              {publicList.map((att) => (
                <li
                  key={att.id}
                  className="flex items-center justify-between gap-2 bg-white px-3 py-1.5 rounded-lg border border-blue-100 text-xs"
                >
                  <span className="font-medium text-slate-800">
                    {att.display_name}
                    {att.guests_count > 1 && (
                      <span className="ml-1.5 text-blue-700 font-semibold">
                        ({att.guests_count} pers.)
                      </span>
                    )}
                  </span>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => handleRemoveAttendee(att)}
                      className="p-1 text-slate-400 hover:text-red-600"
                      title="Supprimer cet inscrit"
                      aria-label={`Supprimer ${att.display_name}`}
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
