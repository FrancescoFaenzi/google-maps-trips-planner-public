import React, { useMemo, useRef, useState } from 'react';
import {
  Users,
  UserPlus,
  Flame,
  ThumbsUp,
  Trash2,
  Edit3,
  X,
  Check,
  Bookmark,
  Download,
  Upload,
  FolderOpen,
  Sparkles,
  RotateCcw,
} from 'lucide-react';
import {
  BudgetTier,
  GroupMember,
  PlaceCategory,
  SavedGroupSnapshot,
  SavedPlace,
  TravelPace,
} from '../types/trip';
import { deriveGroupProfile } from '../utils/tripOptimizer';
import { parseImportedGroupJson, serializeSavedGroupJson } from '../utils/localDb';
import { downloadFile } from '../utils/calendarExport';
import {
  localizeCategoryLabel,
  localizeDefaultMemberName,
  localizeDietaryOption,
  localizeGroupSummaryText,
  useLanguage,
} from '../i18n/LanguageContext';
import { localizeUnknownError } from '../shared/errorCodes';
import { useTransientMessage } from '../hooks/useTransientMessage';

interface GroupRosterViewProps {
  members: GroupMember[];
  places: SavedPlace[];
  savedGroups: SavedGroupSnapshot[];
  onAddMember: (member: GroupMember) => void;
  onUpdateMember: (member: GroupMember) => void;
  onDeleteMember: (id: string) => void;
  onSelectMustSee: (memberId: string, placeId: string) => void;
  onSaveCurrentGroup: (name: string, note?: string) => void;
  onLoadSavedGroup: (snapshot: SavedGroupSnapshot) => void;
  onDeleteSavedGroup: (id: string) => void;
  onImportSavedGroup: (snapshot: SavedGroupSnapshot) => void;
  onResetToDefault: () => void;
}

const AVATAR_COLORS = [
  '#2563EB', '#059669', '#D97706', '#7C3AED', '#DB2777', '#0891B2', '#DC2626', '#4F46E5'
];

const ALL_INTERESTS: PlaceCategory[] = [
  'Sightseeing',
  'Food & Drink',
  'Culture & Museum',
  'Nature & Outdoors',
  'Viewpoint',
  'Cafe & Bakery',
  'Shopping & Nightlife',
];

const DIETARY_OPTIONS = [
  'None',
  'Vegetarian',
  'Vegan',
  'Gluten-Free',
  'Halal',
  'Kosher',
  'Pescatarian',
  'Dairy-Free',
];

export const GroupRosterView: React.FC<GroupRosterViewProps> = ({
  members,
  places,
  savedGroups,
  onAddMember,
  onUpdateMember,
  onDeleteMember,
  onSaveCurrentGroup,
  onLoadSavedGroup,
  onDeleteSavedGroup,
  onImportSavedGroup,
  onResetToDefault,
}) => {
  const { lang, locale, tx } = useLanguage();
  const [showMemberModal, setShowMemberModal] = useState(false);
  const [editingMember, setEditingMember] = useState<GroupMember | null>(null);
  const [showSaveGroupModal, setShowSaveGroupModal] = useState(false);
  const [confirmResetDefault, setConfirmResetDefault] = useState(false);
  const [groupSaveName, setGroupSaveName] = useState('');
  const [groupSaveNote, setGroupSaveNote] = useState('');
  const [groupFeedback, showGroupFeedback] = useTransientMessage<string>(null);
  const [groupError, setGroupError] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  // Form state
  const [name, setName] = useState('');
  const [role, setRole] = useState<'Leader' | 'Traveler'>('Traveler');
  const [pace, setPace] = useState<TravelPace>('moderate');
  const [budget, setBudget] = useState<BudgetTier>('$$');
  const [avatarColor, setAvatarColor] = useState(AVATAR_COLORS[0]);
  const [selectedDietary, setSelectedDietary] = useState<string[]>(['None']);
  const [selectedInterests, setSelectedInterests] = useState<PlaceCategory[]>([
    'Sightseeing', 'Food & Drink'
  ]);

  const groupProfile = useMemo(() => deriveGroupProfile(members), [members]);

  const handleOpenSaveGroup = () => {
    const names = members
      .map((m) => localizeDefaultMemberName(m.name, lang))
      .slice(0, 3)
      .join(', ');
    setGroupSaveName(
      names
        ? tx(`Gruppo ${names}`, `${names} Group`)
        : tx('Il mio Gruppo di Viaggio', 'My Travel Group')
    );
    setGroupSaveNote('');
    setShowSaveGroupModal(true);
  };

  const handleSubmitSaveGroup = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = groupSaveName.trim();
    if (!trimmed) return;
    onSaveCurrentGroup(trimmed, groupSaveNote.trim() || undefined);
    setShowSaveGroupModal(false);
    showGroupFeedback(
      tx(
        `Gruppo "${trimmed}" salvato e riutilizzabile in qualsiasi destinazione.`,
        `Group "${trimmed}" saved and reusable for any destination.`
      ),
      4000
    );
  };

  const handleImportGroupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setGroupError(null);
    try {
      const text = await file.text();
      const parsed = parseImportedGroupJson(text);
      onImportSavedGroup(parsed);
      showGroupFeedback(
        tx(
          `Gruppo "${parsed.name}" importato nella libreria (${parsed.members.length} partecipanti).`,
          `Group "${parsed.name}" imported into library (${parsed.members.length} members).`
        ),
        4000
      );
    } catch (err) {
      setGroupError(localizeUnknownError(err, lang, 'INVALID_BACKUP_FORMAT'));
    }
  };

  const handleExportGroupJson = (snapshot: SavedGroupSnapshot) => {
    const slug = snapshot.name.replace(/[^a-z0-9]+/gi, '_').slice(0, 48);
    downloadFile(
      serializeSavedGroupJson(snapshot),
      `${slug}_${lang === 'en' ? 'group' : 'gruppo'}.json`,
      'application/json'
    );
  };

  const handleOpenAdd = () => {
    setEditingMember(null);
    setName('');
    setRole('Traveler');
    setPace('moderate');
    setBudget('$$');
    setAvatarColor(AVATAR_COLORS[members.length % AVATAR_COLORS.length]);
    setSelectedDietary(['None']);
    setSelectedInterests(['Sightseeing', 'Food & Drink']);
    setShowMemberModal(true);
  };

  const handleOpenEdit = (m: GroupMember) => {
    setEditingMember(m);
    setName(m.name);
    setRole(m.role);
    setPace(m.pace);
    setBudget(m.budget);
    setAvatarColor(m.avatarColor);
    setSelectedDietary(m.dietary.length ? m.dietary : ['None']);
    setSelectedInterests(m.interests.length ? m.interests : ['Sightseeing']);
    setShowMemberModal(true);
  };

  const handleSaveMember = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    if (editingMember) {
      onUpdateMember({
        ...editingMember,
        name: name.trim(),
        role,
        pace,
        budget,
        avatarColor,
        dietary: selectedDietary,
        interests: selectedInterests,
      });
    } else {
      const newMember: GroupMember = {
        id: `m-${Date.now()}`,
        name: name.trim(),
        role,
        pace,
        budget,
        avatarColor,
        dietary: selectedDietary,
        interests: selectedInterests,
        mustSeePlaceIds: [],
      };
      onAddMember(newMember);
    }
    setShowMemberModal(false);
  };

  const toggleDietary = (item: string) => {
    if (item === 'None') {
      setSelectedDietary(['None']);
      return;
    }
    const filtered = selectedDietary.filter(d => d !== 'None');
    if (filtered.includes(item)) {
      const updated = filtered.filter(d => d !== item);
      setSelectedDietary(updated.length ? updated : ['None']);
    } else {
      setSelectedDietary([...filtered, item]);
    }
  };

  const toggleInterest = (cat: PlaceCategory) => {
    if (selectedInterests.includes(cat)) {
      if (selectedInterests.length > 1) {
        setSelectedInterests(selectedInterests.filter(i => i !== cat));
      }
    } else {
      setSelectedInterests([...selectedInterests, cat]);
    }
  };

  // Memoized single-pass vote & consensus analysis (avoids O(M * N) per render)
  const { yesVotesByMemberId, unanimousPlaces, highInterestPlaces } = useMemo(() => {
    const countsByMember: Record<string, number> = {};
    for (const m of members) {
      countsByMember[m.id] = 0;
    }
    const unanimous: SavedPlace[] = [];
    const highInterest: SavedPlace[] = [];
    const memberCount = members.length;
    const majorityThreshold = Math.ceil(memberCount / 2);

    if (memberCount > 0) {
      for (const p of places) {
        let yesCount = 0;
        for (const m of members) {
          if (p.votes[m.id] === 'yes') {
            yesCount++;
            countsByMember[m.id] = (countsByMember[m.id] || 0) + 1;
          }
        }
        if (yesCount === memberCount) {
          unanimous.push(p);
        } else if (yesCount >= majorityThreshold) {
          highInterest.push(p);
        }
      }
    }

    return {
      yesVotesByMemberId: countsByMember,
      unanimousPlaces: unanimous,
      highInterestPlaces: highInterest,
    };
  }, [places, members]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {tx('Travel Group & Profili di Viaggio', 'Travel Group & Traveler Profiles')}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            {tx(
              "Ritmo, budget, interessi e dieta di ogni partecipante guidano direttamente l'ottimizzazione globale dell'itinerario (e i giorni non personalizzati).",
              'Each traveler’s pace, budget, interests, and dietary needs directly drive global itinerary optimization (and days without custom overrides).'
            )}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleOpenSaveGroup}
            disabled={members.length === 0}
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-slate-800 bg-white border border-slate-300 rounded-lg shadow-2xs hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50"
            title={tx(
              'Salva questo gruppo con tutte le preferenze per ricaricarlo in altri viaggi e destinazioni',
              'Save this group and all its preferences to reuse on other trips and destinations'
            )}
          >
            <Bookmark className="w-3.5 h-3.5 text-blue-600" />
            <span>{tx('Salva Gruppo', 'Save Group')}</span>
          </button>

          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200 transition-colors cursor-pointer"
            title={tx(
              'Importa un profilo di gruppo salvato in formato JSON',
              'Import a saved group profile in JSON format'
            )}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{tx('Importa JSON', 'Import JSON')}</span>
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleImportGroupFile}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => setConfirmResetDefault((prev) => !prev)}
            className={`flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
              confirmResetDefault
                ? 'text-amber-900 bg-amber-50 border-amber-300'
                : 'text-slate-700 bg-white border-slate-200 hover:bg-slate-50'
            }`}
            title={tx(
              'Ripristina i partecipanti al profilo predefinito (mantiene Gruppi Salvati e Must-see)',
              'Reset active members to the default profile (keeps Saved Groups and Must-sees)'
            )}
          >
            <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
            <span>{tx('Ripristina default', 'Reset to default')}</span>
          </button>

          <button
            type="button"
            onClick={handleOpenAdd}
            className="flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg shadow-xs hover:bg-blue-700 transition-colors cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>{tx('Aggiungi Partecipante', 'Add Member')}</span>
          </button>
        </div>
      </div>

      {confirmResetDefault && (
        <div className="mb-4 px-4 py-3 rounded-xl bg-amber-50 border border-amber-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-950">
          <div>
            <span className="font-bold">
              {tx(
                'Ripristinare solo i partecipanti attivi al default?',
                'Reset active members to default?'
              )}
            </span>
            {lang === 'en' ? (
              <p className="text-amber-900/90 mt-0.5">
                This restores the initial profile (1 member: Me · Organizer, balanced pace, $$ budget). Your <strong>Saved Groups</strong> and all <strong>Must-see / Skip</strong> votes will remain intact.
              </p>
            ) : (
              <p className="text-amber-900/90 mt-0.5">
                Verrà impostato il profilo iniziale (1 partecipante: Io · Organizzatore, ritmo moderato, budget $$). I tuoi <strong>Gruppi Salvati</strong> e tutti i <strong>Must-see / Salta</strong> resteranno intatti.
              </p>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setConfirmResetDefault(false)}
              className="px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-amber-900 font-semibold hover:bg-amber-100/60 cursor-pointer"
            >
              {tx('Annulla', 'Cancel')}
            </button>
            <button
              type="button"
              onClick={() => {
                onResetToDefault();
                setConfirmResetDefault(false);
                showGroupFeedback(
                  tx(
                    'Partecipanti ripristinati al default (Gruppi Salvati e Must-see mantenuti).',
                    'Members reset to default (Saved Groups and Must-sees kept).'
                  ),
                  4500
                );
              }}
              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold cursor-pointer"
            >
              {tx('Conferma ripristino', 'Confirm reset')}
            </button>
          </div>
        </div>
      )}

      {groupFeedback && (
        <div className="mb-4 px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-900">
          {groupFeedback}
        </div>
      )}
      {groupError && (
        <div className="mb-4 px-4 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800">
          {groupError}
        </div>
      )}

      {/* Live Impact on Global Itinerary Card */}
      <div className="bg-blue-50/60 border border-blue-200 rounded-xl p-4 mb-6 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0 mt-0.5">
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <div className="text-xs font-bold text-blue-950 uppercase tracking-wider">
              {tx(
                'Impatto attivo sulla programmazione globale',
                'Live impact on global trip planning'
              )}
            </div>
            <p className="text-xs text-blue-900 mt-0.5 font-medium">
              {localizeGroupSummaryText(groupProfile.summaryText, lang)}
            </p>
            <p className="text-[11px] text-blue-700/90 mt-0.5">
              {tx(
                'Ogni modifica aggiorna automaticamente i criteri globali (ritmo, budget, interessi e dieta) e ricalcola i giorni che ereditano da Globale.',
                'Every change automatically updates global planning criteria (pace, budget, interests, dietary) and recalculates days inheriting from Global.'
              )}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 text-[11px] font-mono font-bold text-blue-900 shrink-0 flex-wrap">
          <span className="px-2 py-1 rounded bg-white border border-blue-200">
            {tx(
              `Musei: ${groupProfile.recommendedDailyPace.museumsPerDay}/g`,
              `Museums: ${groupProfile.recommendedDailyPace.museumsPerDay}/d`
            )}
          </span>
          <span className="px-2 py-1 rounded bg-white border border-blue-200">
            {tx(
              `Ristoranti: ${groupProfile.recommendedDailyPace.restaurantsPerDay}/g`,
              `Restaurants: ${groupProfile.recommendedDailyPace.restaurantsPerDay}/d`
            )}
          </span>
          <span className="px-2 py-1 rounded bg-white border border-blue-200">
            Budget: {groupProfile.budgetLabel}
          </span>
        </div>
      </div>

      {/* Member cards grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5 mb-10">
        {members.map((member) => {
          const yesVotesCount = yesVotesByMemberId[member.id] || 0;
          const displayName = localizeDefaultMemberName(member.name, lang);
          const roleLabel =
            member.role === 'Leader'
              ? tx('Organizzatore', 'Organizer')
              : tx('Partecipante', 'Traveler');
          const paceLabel =
            member.pace === 'relaxed'
              ? tx('Rilassato', 'Relaxed')
              : member.pace === 'moderate'
              ? tx('Bilanciato', 'Moderate')
              : tx('Intenso', 'Packed');
          return (
            <div
              key={member.id}
              className="bg-white border border-slate-200/90 rounded-xl p-5 shadow-2xs hover:shadow-sm transition-all flex flex-col justify-between"
            >
              <div>
                <div className="flex items-start justify-between gap-3 mb-3">
                  <div className="flex items-center gap-3">
                    <div
                      className="w-11 h-11 rounded-full text-white font-bold flex items-center justify-center text-sm shadow-xs"
                      style={{ backgroundColor: member.avatarColor }}
                    >
                      {displayName.charAt(0)}
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 leading-tight">
                        {displayName}
                      </h3>
                      <span className="text-[11px] font-medium text-slate-500">
                        {roleLabel}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleOpenEdit(member)}
                      className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
                      title={tx('Modifica partecipante', 'Edit member')}
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    {members.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onDeleteMember(member.id)}
                        className="text-slate-400 hover:text-rose-600 p-1 cursor-pointer"
                        title={tx('Rimuovi partecipante', 'Remove member')}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Profile specs */}
                <div className="space-y-2 text-xs pt-2 border-t border-slate-100">
                  <div className="flex items-center justify-between text-slate-600">
                    <span className="text-slate-400">{tx('Ritmo:', 'Pace Style:')}</span>
                    <span className="font-semibold text-slate-800">
                      {paceLabel} (~{member.pace === 'relaxed' ? '3' : member.pace === 'moderate' ? '4-5' : '6+'} {tx('tappe/g', 'stops/day')})
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-slate-600">
                    <span className="text-slate-400">{tx('Fascia Budget:', 'Budget Tier:')}</span>
                    <span className="font-mono font-semibold text-slate-800">
                      {member.budget}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-slate-600">
                    <span className="text-slate-400">{tx('Dieta:', 'Dietary:')}</span>
                    <span className="font-medium text-slate-700 truncate max-w-[120px]">
                      {member.dietary.map((d) => localizeDietaryOption(d, lang)).join(', ')}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-slate-600">
                    <span className="text-slate-400">{tx('Voti Must-see:', 'Picks Voted Yes:')}</span>
                    <span className="font-mono font-semibold text-emerald-600">
                      {yesVotesCount} {tx(yesVotesCount === 1 ? 'luogo' : 'luoghi', yesVotesCount === 1 ? 'place' : 'places')}
                    </span>
                  </div>
                </div>

                {/* Interests tags */}
                <div className="mt-3 pt-2 border-t border-slate-100">
                  <span className="text-[11px] font-medium text-slate-400 block mb-1.5">
                    {tx('Interessi:', 'Interests:')}
                  </span>
                  <div className="flex flex-wrap gap-1 text-[11px] text-slate-600">
                    {member.interests.map((i) => (
                      <span key={i} className="bg-slate-100 px-2 py-0.5 rounded text-slate-700">
                        {localizeCategoryLabel(i, lang)}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Saved Reusable Travel Groups Library */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-2xs mb-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center">
              <Users className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                {tx(
                  `Gruppi di Viaggio Salvati (${savedGroups.length})`,
                  `Saved Travel Groups (${savedGroups.length})`
                )}
              </h2>
              <p className="text-xs text-slate-500">
                {tx(
                  'Ricarica istantaneamente un gruppo con tutte le sue preferenze anche su altri itinerari e destinazioni diverse.',
                  'Instantly reload a group with all its preferences across other itineraries and destinations.'
                )}
              </p>
            </div>
          </div>
        </div>

        {savedGroups.length === 0 ? (
          <div className="text-xs text-slate-500 bg-slate-50 border border-dashed border-slate-200 rounded-xl p-4 text-center">
            {lang === 'en' ? (
              <>
                No saved groups yet. Configure the members above and click{' '}
                <strong className="text-slate-700">&quot;Save Group&quot;</strong> to reuse them later.
              </>
            ) : (
              <>
                Nessun gruppo salvato ancora. Configura i partecipanti qui sopra e clicca su{' '}
                <strong className="text-slate-700">&quot;Salva Gruppo&quot;</strong> per riutilizzarlo in futuro.
              </>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {savedGroups.map((grp) => {
              const prof = deriveGroupProfile(grp.members);
              return (
                <div
                  key={grp.id}
                  className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 hover:bg-white transition-colors flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-slate-900 truncate">
                          {grp.name}
                        </h3>
                        <p className="text-[11px] text-slate-500">
                          {grp.members.length}{' '}
                          {lang === 'en'
                            ? grp.members.length === 1
                              ? 'member'
                              : 'members'
                            : grp.members.length === 1
                            ? 'partecipante'
                            : 'partecipanti'}{' '}
                          · {new Date(grp.savedAt).toLocaleDateString(locale)}
                        </p>
                      </div>
                      <div className="flex -space-x-1.5 shrink-0">
                        {grp.members.slice(0, 5).map((m) => {
                          const dn = localizeDefaultMemberName(m.name, lang);
                          return (
                            <span
                              key={m.id}
                              title={dn}
                              className="w-6 h-6 rounded-full text-[10px] font-bold text-white flex items-center justify-center ring-2 ring-white"
                              style={{ backgroundColor: m.avatarColor }}
                            >
                              {dn.charAt(0)}
                            </span>
                          );
                        })}
                      </div>
                    </div>

                    {grp.note && (
                      <p className="text-[11px] text-slate-600 italic mt-1.5 line-clamp-2">
                        {grp.note}
                      </p>
                    )}

                    <p className="text-[11px] text-slate-600 mt-2 bg-white border border-slate-200/80 rounded-lg px-2 py-1">
                      {localizeGroupSummaryText(prof.summaryText, lang)}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-1.5 pt-2 border-t border-slate-200/70">
                    <button
                      type="button"
                      onClick={() => {
                        onLoadSavedGroup(grp);
                        showGroupFeedback(
                          tx(
                            `Gruppo "${grp.name}" caricato e applicato all'itinerario globale.`,
                            `Group "${grp.name}" loaded and applied to the global itinerary.`
                          ),
                          4000
                        );
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 transition-colors cursor-pointer"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      <span>{tx('Carica Gruppo', 'Load Group')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExportGroupJson(grp)}
                      className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-blue-700 hover:border-blue-300 transition-colors cursor-pointer"
                      title={tx('Esporta gruppo in JSON', 'Export group as JSON')}
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteSavedGroup(grp.id)}
                      className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-rose-600 hover:border-rose-300 transition-colors cursor-pointer"
                      title={tx('Elimina gruppo salvato', 'Delete saved group')}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Consensus Leaderboard section */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-2xs">
        <div className="flex items-center gap-2.5 mb-4">
          <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center">
            <Flame className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {tx('Consenso del Gruppo & Priorità', 'Group Consensus & Priority Highlights')}
            </h2>
            <p className="text-xs text-slate-500">
              {tx(
                'Luoghi che hanno ricevuto voti unanimi o a maggioranza dai partecipanti.',
                'Places that earned unanimous or majority upvotes from all travelers.'
              )}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Unanimous */}
          <div className="bg-emerald-50/50 border border-emerald-200/70 rounded-xl p-4">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-bold text-emerald-800 uppercase tracking-wider flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5" />{' '}
                {tx('Preferiti Unanimi del Gruppo (100% Sì)', 'Unanimous Group Favorites (100% Yes)')}
              </span>
              <span className="text-xs font-mono font-semibold text-emerald-700">
                {unanimousPlaces.length}
              </span>
            </div>

            {unanimousPlaces.length === 0 ? (
              <p className="text-xs text-slate-500 italic py-2">
                {tx(
                  'Nessun luogo ha ancora il 100% di consenso. Vai in Liste & Luoghi per votare i Must-see!',
                  'No places have 100% agreement yet. Switch to the Saved Places tab and vote on places together!'
                )}
              </p>
            ) : (
              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {unanimousPlaces.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between p-2.5 bg-white border border-emerald-200 rounded-lg text-xs"
                  >
                    <div>
                      <span className="font-semibold text-slate-900 block">{p.title}</span>
                      <span className="text-slate-500">
                        {localizeCategoryLabel(p.category, lang)} {p.rating ? `· ${p.rating}★` : ''}
                      </span>
                    </div>
                    <span className="text-emerald-700 font-semibold px-2 py-0.5 bg-emerald-100 rounded text-[11px]">
                      {tx('Confermato', 'Locked in')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* High Interest */}
          <div className="bg-blue-50/50 border border-blue-200/70 rounded-xl p-4">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-bold text-blue-800 uppercase tracking-wider flex items-center gap-1.5">
                <ThumbsUp className="w-3.5 h-3.5" />{' '}
                {tx('Luoghi a Maggioranza (>50% Sì)', 'Majority Popular Spots (>50% Yes)')}
              </span>
              <span className="text-xs font-mono font-semibold text-blue-700">
                {highInterestPlaces.length}
              </span>
            </div>

            {highInterestPlaces.length === 0 ? (
              <p className="text-xs text-slate-500 italic py-2">
                {tx(
                  'Vota i luoghi nella scheda Liste & Luoghi per costruire il consenso del gruppo.',
                  'Vote on places in the Saved Places tab to build group consensus.'
                )}
              </p>
            ) : (
              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {highInterestPlaces.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between p-2.5 bg-white border border-blue-200 rounded-lg text-xs"
                  >
                    <div>
                      <span className="font-semibold text-slate-900 block">{p.title}</span>
                      <span className="text-slate-500">
                        {localizeCategoryLabel(p.category, lang)} · {p.address}
                      </span>
                    </div>
                    <span className="text-blue-700 font-semibold px-2 py-0.5 bg-blue-100 rounded text-[11px]">
                      {tx('In testa', 'Top contender')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Add / Edit Member Modal */}
      {showMemberModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-xl border border-slate-200">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-slate-900">
                {editingMember
                  ? tx('Modifica Profilo Partecipante', 'Edit Traveler Profile')
                  : tx('Aggiungi Partecipante', 'Add Group Member')}
              </h3>
              <button
                type="button"
                onClick={() => setShowMemberModal(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveMember} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {tx('Nome / Soprannome *', 'Full Name / Nickname *')}
                </label>
                <input
                  type="text"
                  required
                  placeholder={tx('es. Marco, Elena, Leo...', 'e.g. Marco, Elena, Leo...')}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full text-sm px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {tx('Ruolo nel Gruppo', 'Group Role')}
                  </label>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value as 'Leader' | 'Traveler')}
                    className="w-full text-sm px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="Traveler">{tx('Partecipante', 'Traveler')}</option>
                    <option value="Leader">{tx('Organizzatore', 'Organizer')}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {tx('Ritmo Quotidiano', 'Daily Pace')}
                  </label>
                  <select
                    value={pace}
                    onChange={(e) => setPace(e.target.value as TravelPace)}
                    className="w-full text-sm px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="relaxed">{tx('Rilassato (~3 tappe/g)', 'Relaxed (~3 stops/day)')}</option>
                    <option value="moderate">{tx('Bilanciato (~4-5 tappe/g)', 'Balanced (~4-5 stops/day)')}</option>
                    <option value="packed">{tx('Intenso (~6+ tappe/g)', 'Packed (~6+ stops/day)')}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {tx('Fascia Budget', 'Budget Tier')}
                  </label>
                  <div className="grid grid-cols-3 gap-1 bg-slate-100 p-1 rounded-lg h-[38px]">
                    {(['$', '$$', '$$$'] as BudgetTier[]).map((tier) => (
                      <button
                        key={tier}
                        type="button"
                        onClick={() => setBudget(tier)}
                        className={`rounded text-xs font-mono font-bold transition-colors cursor-pointer ${
                          budget === tier
                            ? 'bg-white text-blue-700 shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                        title={
                          tier === '$'
                            ? tx('Budget contenuto', 'Low budget')
                            : tier === '$$'
                            ? tx('Budget medio', 'Moderate budget')
                            : tx('Budget alto / fine dining', 'High budget / fine dining')
                        }
                      >
                        {tier}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {tx('Colore Avatar', 'Avatar Color')}
                </label>
                <div className="flex items-center gap-2">
                  {AVATAR_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setAvatarColor(c)}
                      className={`w-7 h-7 rounded-full transition-transform cursor-pointer ${
                        avatarColor === c ? 'ring-2 ring-slate-900 ring-offset-2 scale-110' : 'hover:scale-105'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {tx('Preferenze Alimentari', 'Dietary Preferences')}
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {DIETARY_OPTIONS.map((diet) => {
                    const active = selectedDietary.includes(diet);
                    return (
                      <button
                        key={diet}
                        type="button"
                        onClick={() => toggleDietary(diet)}
                        className={`px-2.5 py-1 text-xs rounded-md transition-colors cursor-pointer ${
                          active
                            ? 'bg-blue-600 text-white font-medium'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        {localizeDietaryOption(diet, lang)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {tx('Interessi di Viaggio', 'Travel Interests')}
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {ALL_INTERESTS.map((cat) => {
                    const active = selectedInterests.includes(cat);
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => toggleInterest(cat)}
                        className={`px-2.5 py-1 text-xs rounded-md transition-colors cursor-pointer ${
                          active
                            ? 'bg-emerald-600 text-white font-medium'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        {localizeCategoryLabel(cat, lang)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowMemberModal(false)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  {tx('Annulla', 'Cancel')}
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-xs cursor-pointer"
                >
                  {editingMember
                    ? tx('Salva Modifiche', 'Save Changes')
                    : tx('Aggiungi Partecipante', 'Add Member')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Save Current Travel Group Modal */}
      {showSaveGroupModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-slate-200">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-base font-bold text-slate-900">
                {tx('Salva Profilo Gruppo di Viaggio', 'Save Travel Group Profile')}
              </h3>
              <button
                type="button"
                onClick={() => setShowSaveGroupModal(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-500 mb-4">
              {tx(
                `Verranno salvati tutti i partecipanti (${members.length}) con ritmo, budget, interessi e dieta. Potrai ricaricarli in qualsiasi altra destinazione.`,
                `All members (${members.length}) will be saved along with their pace, budget, interests, and dietary preferences. You can reload them in any other destination.`
              )}
            </p>
            <form onSubmit={handleSubmitSaveGroup} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {tx('Nome del Gruppo *', 'Group Name *')}
                </label>
                <input
                  type="text"
                  required
                  value={groupSaveName}
                  onChange={(e) => setGroupSaveName(e.target.value)}
                  placeholder={tx(
                    'es. Famiglia estate, Amici weekend...',
                    'e.g. Summer family, Weekend friends...'
                  )}
                  className="w-full text-sm px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {tx('Nota (opzionale)', 'Note (optional)')}
                </label>
                <input
                  type="text"
                  value={groupSaveNote}
                  onChange={(e) => setGroupSaveNote(e.target.value)}
                  placeholder={tx(
                    'es. Preferenza musei e ristoranti vegetariani',
                    'e.g. Prefers museums and vegetarian restaurants'
                  )}
                  className="w-full text-sm px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowSaveGroupModal(false)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  {tx('Annulla', 'Cancel')}
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-xs cursor-pointer"
                >
                  {tx('Salva Gruppo', 'Save Group')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
