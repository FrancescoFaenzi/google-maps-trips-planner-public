import React, { useState } from 'react';
import {
  CheckCircle2,
  Compass,
  ExternalLink,
  Loader2,
  MapPin,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { MapListSource } from '../../types/trip';
import { useLanguage } from '../../i18n/LanguageContext';

interface ListsManagerPanelProps {
  lists: MapListSource[];
  pendingGeocodePlacesCount: number;
  pendingByListId: Record<string, number>;
  hasCustomTakeoutReplacement: boolean;
  defaultListsTotal: number;
  restoringDefaults: boolean;
  isGeocoding: boolean;
  geocodeProgress: string | null;
  canGeocode: boolean;
  geocodeBatchLimit: number;
  addingList: boolean;
  onToggleListEnabled: (listId: string) => void;
  onRemoveList: (listId: string) => void;
  onRestoreDefaultLists: () => Promise<void>;
  onResolvePendingCoordinates: () => Promise<void>;
  onStopGeocoding: () => void;
  onAddSharedListSubmit: (label: string, url: string) => Promise<boolean>;
}

export const ListsManagerPanel: React.FC<ListsManagerPanelProps> = ({
  lists,
  pendingGeocodePlacesCount,
  pendingByListId,
  hasCustomTakeoutReplacement,
  defaultListsTotal,
  restoringDefaults,
  isGeocoding,
  geocodeProgress,
  canGeocode,
  geocodeBatchLimit,
  addingList,
  onToggleListEnabled,
  onRemoveList,
  onRestoreDefaultLists,
  onResolvePendingCoordinates,
  onStopGeocoding,
  onAddSharedListSubmit,
}) => {
  const { lang, locale, tx } = useLanguage();
  const [confirmRestoreDefaults, setConfirmRestoreDefaults] = useState(false);
  const [newListLabel, setNewListLabel] = useState('');
  const [newListUrl, setNewListUrl] = useState('');

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newListLabel.trim() || !newListUrl.trim()) return;
    const ok = await onAddSharedListSubmit(newListLabel.trim(), newListUrl.trim());
    if (ok) {
      setNewListLabel('');
      setNewListUrl('');
    }
  };

  return (
    <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/60">
        <div className="flex items-center gap-3">
          <span className="w-7 h-7 rounded-full bg-blue-600 text-white font-mono text-xs font-extrabold flex items-center justify-center shrink-0">
            2
          </span>
          <div>
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <span>
                {tx(
                  `Gestisci e attiva le liste (${lists.length})`,
                  `Manage and enable lists (${lists.length})`
                )}
              </span>
            </h2>
            <p className="text-xs text-slate-500">
              {tx(
                'Solo le liste spuntate compaiono su Mappa e vengono usate per generare gli itinerari. Puoi collegare ulteriori link condivisi qui sotto.',
                'Only checked lists appear on the Map and are used to generate itineraries. You can link additional shared URLs below.'
              )}
            </p>
          </div>
        </div>

        {defaultListsTotal > 0 && hasCustomTakeoutReplacement && (
          <button
            type="button"
            disabled={restoringDefaults}
            onClick={() => setConfirmRestoreDefaults((prev) => !prev)}
            className="h-9 px-3 rounded-lg bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            {restoringDefaults ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
            )}
            <span>
              {tx(
                `Ripristina le ${defaultListsTotal} liste predefinite`,
                `Restore the ${defaultListsTotal} default lists`
              )}
            </span>
          </button>
        )}
      </div>

      {/* Inline 2-step confirmation to restore the default lists */}
      {defaultListsTotal > 0 && confirmRestoreDefaults && (
        <div className="px-5 py-3 bg-amber-50 border-b border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-950">
          <div>
            <span className="font-bold">
              {tx(
                `Ripristinare le ${defaultListsTotal} liste predefinite?`,
                `Restore the ${defaultListsTotal} default lists?`
              )}
            </span>
            <span className="ml-1 text-amber-900">
              {tx(
                `Le liste importate dal tuo Takeout verranno sostituite dalle ${defaultListsTotal} liste originali dell'app.`,
                `Lists imported from your Takeout will be replaced by the ${defaultListsTotal} original default lists.`
              )}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setConfirmRestoreDefaults(false)}
              className="px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-amber-900 font-semibold hover:bg-amber-100/60 cursor-pointer"
            >
              {tx('Annulla', 'Cancel')}
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirmRestoreDefaults(false);
                void onRestoreDefaultLists();
              }}
              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold cursor-pointer"
            >
              {tx('Conferma ripristino', 'Confirm restore')}
            </button>
          </div>
        </div>
      )}

      {/* Takeout CSV Coordinate Resolution Helper (Places API New) */}
      {pendingGeocodePlacesCount > 0 && (
        <div className="px-5 py-3.5 bg-indigo-50/75 border-b border-indigo-200 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
          <div className="flex items-start gap-2.5 text-indigo-950">
            <Compass className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold">
                {tx(
                  `${pendingGeocodePlacesCount} luoghi da CSV Google Takeout non hanno coordinate GPS incluse`,
                  `${pendingGeocodePlacesCount} places from Google Takeout CSV have no GPS coordinates`
                )}
              </div>
              {lang === 'en' ? (
                <p className="text-indigo-900/85 mt-0.5">
                  Google Takeout <code>.csv</code> files contain names and links but often omit latitude/longitude. Use automatic Google Places lookup to display them on Map and Itinerary right away.
                </p>
              ) : (
                <p className="text-indigo-900/85 mt-0.5">
                  I file <code>.csv</code> di Google Takeout contengono titolo e link ma spesso omettono latitudine/longitudine. Usa la localizzazione automatica tramite Google Places per renderli subito visibili su Mappa e Itinerario.
                </p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {isGeocoding ? (
              <>
                <span className="font-mono text-[11px] font-semibold text-indigo-800 flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  {geocodeProgress}
                </span>
                <button
                  type="button"
                  onClick={onStopGeocoding}
                  className="px-2.5 py-1.5 rounded-lg bg-white border border-indigo-300 text-indigo-900 font-semibold hover:bg-indigo-100 cursor-pointer"
                >
                  {tx('Ferma', 'Stop')}
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={!canGeocode}
                onClick={() => void onResolvePendingCoordinates()}
                className="px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <MapPin className="w-3.5 h-3.5" />
                <span>
                  {tx(
                    `Localizza ${Math.min(geocodeBatchLimit, pendingGeocodePlacesCount)} luoghi ora`,
                    `Locate ${Math.min(geocodeBatchLimit, pendingGeocodePlacesCount)} places now`
                  )}
                </span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Lists Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <th className="py-2.5 px-4">{tx('Attiva', 'Active')}</th>
              <th className="py-2.5 px-4">{tx('Lista', 'List')}</th>
              <th className="py-2.5 px-4">{tx('Origine', 'Source')}</th>
              <th className="py-2.5 px-4 text-right">{tx('Luoghi su mappa', 'Places on map')}</th>
              <th className="py-2.5 px-4">{tx('Stato', 'Status')}</th>
              <th className="py-2.5 px-4 text-right">{tx('Azioni', 'Actions')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-xs">
            {lists.length === 0 && (
              <tr>
                <td colSpan={6} className="py-8 px-5 text-center text-slate-500">
                  <div className="max-w-lg mx-auto space-y-1">
                    <div className="font-semibold text-slate-700">
                      {tx(
                        'Nessuna lista ancora collegata',
                        'No lists connected yet'
                      )}
                    </div>
                    <p className="text-[11px] leading-relaxed">
                      {tx(
                        'Inizia caricando il tuo archivio Google Takeout nello Step 1 sopra, oppure incolla il tuo primo link condiviso di Google Maps nel modulo qui sotto.',
                        'Start by uploading your Google Takeout archive in Step 1 above, or paste your first shared Google Maps link in the form below.'
                      )}
                    </p>
                  </div>
                </td>
              </tr>
            )}
            {lists.map((list) => {
              const pendingCount = pendingByListId[list.id] || 0;
              return (
                <tr key={list.id} className="hover:bg-slate-50/60">
                  <td className="py-2.5 px-4">
                    <input
                      type="checkbox"
                      checked={list.enabled}
                      onChange={() => onToggleListEnabled(list.id)}
                      className="w-4 h-4 rounded border-slate-300 text-blue-600 cursor-pointer"
                    />
                  </td>
                  <td className="py-2.5 px-4">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: list.color }}
                      />
                      <span className="font-semibold text-slate-900">{list.label}</span>
                      {list.remoteName && list.remoteName !== list.label && (
                        <span className="text-[11px] text-slate-400">({list.remoteName})</span>
                      )}
                    </div>
                  </td>
                  <td className="py-2.5 px-4 text-slate-600">
                    {list.sourceType === 'shared_url'
                      ? tx('Link condiviso Live', 'Live shared link')
                      : 'Google Takeout'}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums">
                    <span>{list.itemCount.toLocaleString(locale)}</span>
                    {pendingCount > 0 && (
                      <span className="ml-1.5 text-[10px] font-sans font-semibold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                        {tx(`+${pendingCount} da localizzare`, `+${pendingCount} to locate`)}
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-4">
                    {list.syncStatus === 'syncing' && (
                      <span className="text-blue-600 font-medium inline-flex items-center gap-1">
                        <Loader2 className="w-3 h-3 animate-spin" /> Sync...
                      </span>
                    )}
                    {list.syncStatus === 'synced' && (
                      <span className="text-emerald-700 font-medium inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" /> {tx('Pronta', 'Ready')}
                      </span>
                    )}
                    {list.syncStatus === 'error' && (
                      <span className="text-rose-600 font-medium" title={list.syncError}>
                        {tx('Errore sync', 'Sync error')}
                      </span>
                    )}
                    {(!list.syncStatus || list.syncStatus === 'idle') && (
                      <span className="text-slate-400">{tx('In attesa', 'Pending')}</span>
                    )}
                  </td>
                  <td className="py-2.5 px-4 text-right">
                    <div className="inline-flex items-center gap-2">
                      {list.sourceType === 'shared_url' && list.url && (
                        <a
                          href={list.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-slate-400 hover:text-blue-600"
                          title={tx('Apri lista su Google Maps', 'Open list in Google Maps')}
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                      {!list.isDefault && (
                        <button
                          type="button"
                          onClick={() => onRemoveList(list.id)}
                          className="text-slate-400 hover:text-rose-600 cursor-pointer"
                          title={tx('Rimuovi lista', 'Remove list')}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Add Custom Shared List URL Form */}
      <form
        onSubmit={handleFormSubmit}
        className="p-4 bg-slate-50/70 border-t border-slate-100 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
      >
        <input
          type="text"
          value={newListLabel}
          onChange={(e) => setNewListLabel(e.target.value)}
          placeholder={tx(
            'Collega un link condiviso · Nome lista (es. Gelaterie)...',
            'Link a shared URL · List name (e.g. Gelato spots)...'
          )}
          className="h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg sm:w-64 focus:outline-none focus:border-blue-500"
        />
        <input
          type="url"
          value={newListUrl}
          onChange={(e) => setNewListUrl(e.target.value)}
          placeholder={tx(
            'Link Google Maps condiviso (https://maps.app.goo.gl/...)',
            'Shared Google Maps link (https://maps.app.goo.gl/...)'
          )}
          className="h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg flex-1 focus:outline-none focus:border-blue-500"
        />
        <button
          type="submit"
          disabled={addingList || !newListLabel.trim() || !newListUrl.trim()}
          className="h-9 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
        >
          {addingList ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
          <span>{tx('Aggiungi Link Live', 'Add Live Link')}</span>
        </button>
      </form>
    </section>
  );
};
