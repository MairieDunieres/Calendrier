import { useState } from 'react';
import { useSettings } from '../../hooks/useSettings';
import { X, Plus, MapPin, Users } from 'lucide-react';
import { useToast } from '../../contexts/ToastContext';

export default function SettingsPanel() {
  const {
    locations,
    councilMembers,
    updateLocations,
    updateCouncilMembers,
    loading,
  } = useSettings();

  if (loading) {
    return <div className="p-10 text-center text-slate-500">Chargement des paramètres...</div>;
  }

  return (
    <SettingsPanelContent
      key={`${locations.length}-${councilMembers.length}`}
      initialLocations={locations}
      initialMembers={councilMembers}
      updateLocations={updateLocations}
      updateCouncilMembers={updateCouncilMembers}
    />
  );
}

function SettingsPanelContent({
  initialLocations,
  initialMembers,
  updateLocations,
  updateCouncilMembers,
}) {
  const { addToast } = useToast();

  const [localLocations, setLocalLocations] = useState(initialLocations || []);
  const [newLocation, setNewLocation] = useState('');

  const [localMembers, setLocalMembers] = useState(initialMembers || []);
  const [newMember, setNewMember] = useState('');

  const handleAddLocation = async (e) => {
    e.preventDefault();
    const val = newLocation.trim();
    if (!val || localLocations.includes(val)) return;

    const updated = [...localLocations, val];
    setLocalLocations(updated);
    setNewLocation('');
    try {
      await updateLocations(updated);
      addToast('Lieu ajouté avec succès.', 'success');
    } catch {
      addToast('Erreur lors de la sauvegarde du lieu.', 'error');
    }
  };

  const handleRemoveLocation = async (locToRemove) => {
    const updated = localLocations.filter((loc) => loc !== locToRemove);
    setLocalLocations(updated);
    try {
      await updateLocations(updated);
      addToast('Lieu supprimé.', 'info');
    } catch {
      addToast('Erreur lors de la suppression du lieu.', 'error');
    }
  };

  const handleAddMember = async (e) => {
    e.preventDefault();
    const val = newMember.trim();
    if (!val || localMembers.some((m) => m.toLowerCase() === val.toLowerCase())) return;

    const updated = [...localMembers, val].sort((a, b) => a.localeCompare(b, 'fr'));
    setLocalMembers(updated);
    setNewMember('');
    try {
      await updateCouncilMembers(updated);
      addToast('Élu ajouté à la liste.', 'success');
    } catch {
      addToast("Erreur lors de la sauvegarde de l'élu.", 'error');
    }
  };

  const handleRemoveMember = async (memberToRemove) => {
    const updated = localMembers.filter((m) => m !== memberToRemove);
    setLocalMembers(updated);
    try {
      await updateCouncilMembers(updated);
      addToast('Élu retiré de la liste.', 'info');
    } catch {
      addToast("Erreur lors de la suppression de l'élu.", 'error');
    }
  };

  return (
    <div className="overflow-y-auto pb-10 space-y-6 max-w-3xl">
      {/* Bloc Lieux */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 sm:p-8">
        <div className="flex items-center gap-2.5 mb-2">
          <MapPin size={20} className="text-blue-600" />
          <h2 className="text-xl font-bold text-slate-800">Liste des Lieux</h2>
        </div>
        <p className="text-sm text-slate-500 mb-4">
          Ces lieux apparaissent dans la liste déroulante lors de la création d&apos;un événement.
        </p>

        <ul className="space-y-2 mb-4">
          {localLocations.map((loc) => (
            <li
              key={loc}
              className="flex justify-between items-center bg-slate-50 px-4 py-2 rounded-lg border border-slate-100"
            >
              <span className="font-medium text-slate-700 text-sm">{loc}</span>
              <button
                onClick={() => handleRemoveLocation(loc)}
                className="text-slate-400 hover:text-red-500 p-1"
                aria-label={`Supprimer ${loc}`}
              >
                <X size={18} />
              </button>
            </li>
          ))}
          {localLocations.length === 0 && (
            <li className="text-sm text-slate-500 italic">Aucun lieu configuré.</li>
          )}
        </ul>

        <form onSubmit={handleAddLocation} className="flex gap-2">
          <input
            type="text"
            value={newLocation}
            onChange={(e) => setNewLocation(e.target.value)}
            placeholder="Ajouter un lieu (ex: Salle du Conseil, Mairie)..."
            className="flex-grow px-4 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
          />
          <button
            type="submit"
            className="px-4 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-lg text-sm font-medium transition-colors flex items-center gap-1.5"
          >
            <Plus size={16} aria-hidden="true" /> Ajouter
          </button>
        </form>
      </div>

      {/* Bloc Élus du Conseil Municipal */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 sm:p-8">
        <div className="flex items-center gap-2.5 mb-2">
          <Users size={20} className="text-indigo-600" />
          <h2 className="text-xl font-bold text-slate-800">
            Membres du Conseil Municipal
          </h2>
        </div>
        <p className="text-sm text-slate-500 mb-4">
          Pré-remplissez la liste des élus pour leur permettre d&apos;indiquer leur présence en 1 clic sur les réunions et événements.
        </p>

        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-4">
          {localMembers.map((member) => (
            <li
              key={member}
              className="flex justify-between items-center bg-indigo-50/50 px-3.5 py-2 rounded-lg border border-indigo-100"
            >
              <span className="font-medium text-slate-800 text-sm truncate">{member}</span>
              <button
                onClick={() => handleRemoveMember(member)}
                className="text-slate-400 hover:text-red-500 p-1 flex-shrink-0"
                aria-label={`Retirer ${member}`}
              >
                <X size={16} />
              </button>
            </li>
          ))}
          {localMembers.length === 0 && (
            <li className="text-sm text-slate-500 italic sm:col-span-2">
              Aucun membre configuré pour le moment.
            </li>
          )}
        </ul>

        <form onSubmit={handleAddMember} className="flex gap-2">
          <input
            type="text"
            value={newMember}
            onChange={(e) => setNewMember(e.target.value)}
            placeholder="Ajouter un élu (ex: Maxime J., Marie D.)..."
            className="flex-grow px-4 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none"
          />
          <button
            type="submit"
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-sm font-medium transition-colors flex items-center gap-1.5"
          >
            <Plus size={16} aria-hidden="true" /> Ajouter
          </button>
        </form>
      </div>
    </div>
  );
}
