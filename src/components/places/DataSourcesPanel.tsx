import React, { useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Download,
  FileJson,
  FolderArchive,
  HardDriveDownload,
  HelpCircle,
  Link2,
  Loader2,
  RefreshCw,
  Sparkles,
  Upload,
} from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext';

interface DataSourcesPanelProps {
  uploadingTakeout: boolean;
  loadingTakeout: boolean;
  isSyncing: boolean;
  sharedUrlListsCount: number;
  hasCustomTakeoutReplacement: boolean;
  hasBundledStarredAsset: boolean;
  defaultListsTotal: number;
  onTakeoutFilesSelected: (files: File[]) => void;
  onSyncAllLists: () => void;
  onLoadTakeoutAsset: () => void;
}

export const DataSourcesPanel: React.FC<DataSourcesPanelProps> = ({
  uploadingTakeout,
  loadingTakeout,
  isSyncing,
  sharedUrlListsCount,
  hasCustomTakeoutReplacement,
  hasBundledStarredAsset,
  defaultListsTotal,
  onTakeoutFilesSelected,
  onSyncAllLists,
  onLoadTakeoutAsset,
}) => {
  const { lang, tx } = useLanguage();
  const [showTakeoutGuide, setShowTakeoutGuide] = useState(false);
  const takeoutFileRef = useRef<HTMLInputElement>(null);

  return (
    <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3 bg-slate-50/60">
        <div className="flex items-center gap-3">
          <span className="w-7 h-7 rounded-full bg-blue-600 text-white font-mono text-xs font-extrabold flex items-center justify-center shrink-0">
            1
          </span>
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              {tx(
                'Importa o sincronizza i tuoi luoghi salvati da Google Maps',
                'Import or sync your saved places from Google Maps'
              )}
            </h2>
            <p className="text-xs text-slate-500">
              {tx(
                'Scegli se caricare il tuo archivio Google Takeout (per usare il tuo account personale) oppure sincronizzare liste condivise con link pubblico.',
                'Choose whether to upload your Google Takeout archive (to use your personal account) or sync shared lists via public links.'
              )}
            </p>
          </div>
        </div>
      </div>

      <div className="p-5 grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Option A: Google Takeout (.zip or multiple .csv/.json) */}
        <div className="rounded-xl border-2 border-blue-200 bg-blue-50/35 p-4 flex flex-col justify-between gap-3">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-blue-950 flex items-center gap-1.5">
                <FolderArchive className="w-4 h-4 text-blue-600" />
                <span>{tx('A · Carica il tuo Google Takeout', 'A · Upload your Google Takeout')}</span>
              </span>
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-blue-100 text-blue-800">
                {tx('Per ogni utente', 'For any user')}
              </span>
            </div>
            {lang === 'en' ? (
              <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                Upload your <strong>Google Takeout .zip</strong> directly or select multiple <strong>.csv / .json / .geojson</strong> files together. Your Takeout lists will be imported while preserving any active shared URL lists (processed 100% locally in your browser).
              </p>
            ) : (
              <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                Carica direttamente lo <strong>.zip di Google Takeout</strong> oppure seleziona insieme più file <strong>.csv / .json / .geojson</strong>. Le tue liste Takeout verranno importate preservando eventuali liste URL condivise attive (elaborazione 100% locale nel browser).
              </p>
            )}
          </div>

          <div className="space-y-2.5">
            <input
              ref={takeoutFileRef}
              type="file"
              accept=".zip,.json,.geojson,.csv"
              multiple
              className="hidden"
              onChange={(e) => {
                const fileList = e.target.files;
                if (!fileList || fileList.length === 0) return;
                const files = Array.from(fileList);
                e.target.value = '';
                onTakeoutFilesSelected(files);
              }}
            />
            <button
              type="button"
              disabled={uploadingTakeout}
              onClick={() => takeoutFileRef.current?.click()}
              className="w-full h-10 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 transition-colors shadow-2xs"
            >
              {uploadingTakeout ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Upload className="w-4 h-4" />
              )}
              <span>
                {uploadingTakeout
                  ? tx(
                      'Estrazione archivio Takeout in corso...',
                      'Extracting Takeout archive...'
                    )
                  : tx(
                      'Carica .zip Takeout oppure file .csv / .json (multipli)',
                      'Upload Takeout .zip or .csv / .json files (multiple)'
                    )}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setShowTakeoutGuide((prev) => !prev)}
              className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-blue-700 hover:text-blue-900 cursor-pointer"
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span>
                {tx(
                  'Come scaricare i tuoi luoghi da takeout.google.com',
                  'How to download your places from takeout.google.com'
                )}
              </span>
              {showTakeoutGuide ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>

            {showTakeoutGuide && (
              lang === 'en' ? (
                <ol className="text-[11px] text-slate-700 bg-white border border-blue-200/80 rounded-lg p-3 space-y-1.5 list-decimal list-inside leading-snug">
                  <li>
                    Go to{' '}
                    <a
                      href="https://takeout.google.com/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-blue-700 font-semibold underline"
                    >
                      takeout.google.com
                    </a>{' '}
                    and click <strong>Deselect all</strong>.
                  </li>
                  <li>
                    Check <strong>Maps (your places)</strong> (contains <code>Saved Places.json</code> with GPS coordinates) and <strong>Saved</strong> (contains the <code>.csv</code> file for each list).
                  </li>
                  <li>
                    Start the export and download the <strong>.zip</strong> file to your computer.
                  </li>
                  <li>
                    Upload the entire <strong>.zip</strong> file here (no need to unzip) or select individual <code>.csv</code>/<code>.json</code> files.
                  </li>
                </ol>
              ) : (
                <ol className="text-[11px] text-slate-700 bg-white border border-blue-200/80 rounded-lg p-3 space-y-1.5 list-decimal list-inside leading-snug">
                  <li>
                    Vai su{' '}
                    <a
                      href="https://takeout.google.com/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-blue-700 font-semibold underline"
                    >
                      takeout.google.com
                    </a>{' '}
                    e clicca <strong>Deseleziona tutto</strong>.
                  </li>
                  <li>
                    Spunta <strong>Maps (i tuoi luoghi)</strong> (contiene <code>Saved Places.json</code> con coordinate GPS) e <strong>Elementi salvati</strong> (contiene i file <code>.csv</code> di ogni tua lista).
                  </li>
                  <li>
                    Avvia l&apos;esportazione e scarica il file <strong>.zip</strong> sul tuo computer.
                  </li>
                  <li>
                    Carica qui l&apos;intero file <strong>.zip</strong> (senza decomprimerlo) oppure seleziona i singoli <code>.csv</code>/<code>.json</code>.
                  </li>
                </ol>
              )
            )}
          </div>
        </div>

        {/* Option B: Live Shared Google Maps Lists */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 flex flex-col justify-between gap-3">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <Link2 className="w-4 h-4 text-slate-600" />
                <span>
                  {tx(
                    'B · Liste condivise Google Maps (Sync Live)',
                    'B · Shared Google Maps Lists (Live Sync)'
                  )}
                </span>
              </span>
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-200/70 text-slate-700">
                {tx(`${sharedUrlListsCount} link attivi`, `${sharedUrlListsCount} active links`)}
              </span>
            </div>
            {lang === 'en' ? (
              <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                If you use shared Google Maps lists (<code>maps.app.goo.gl</code> links), whenever you add new places in Maps just click <strong>Sync linked lists</strong> to refresh them here.
              </p>
            ) : (
              <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                Se usi liste condivise di Google Maps (link <code>maps.app.goo.gl</code>), quando aggiungi nuovi posti su Maps ti basta cliccare <strong>Sincronizza liste collegate</strong> per aggiornarle qui.
              </p>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={onSyncAllLists}
              disabled={isSyncing || sharedUrlListsCount === 0}
              className="flex-1 min-w-[190px] h-10 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 transition-colors"
              title={
                sharedUrlListsCount === 0
                  ? defaultListsTotal > 0
                    ? tx(
                        'Collega almeno un link condiviso nello Step 2 oppure ripristina le liste predefinite',
                        'Link at least one shared URL in Step 2 or restore the default lists'
                      )
                    : tx(
                        'Collega almeno un link condiviso di Google Maps nello Step 2 qui sotto',
                        'Link at least one shared Google Maps URL in Step 2 below'
                      )
                  : tx(
                      'Aggiorna tutte le liste condivise collegate',
                      'Refresh all linked shared lists'
                    )
              }
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>
                {isSyncing
                  ? tx('Sincronizzazione...', 'Syncing...')
                  : tx('Sincronizza liste collegate', 'Sync linked lists')}
              </span>
            </button>

            {hasBundledStarredAsset && !hasCustomTakeoutReplacement && (
              <button
                type="button"
                onClick={onLoadTakeoutAsset}
                disabled={loadingTakeout}
                className="h-10 px-3 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                title={tx(
                  "Aggiunge il set predefinito Starred Places incluso nell'app",
                  'Adds the bundled Starred Places set included in the app'
                )}
              >
                {loadingTakeout ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                )}
                <span>{tx('+ Starred base', '+ Default Starred')}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};

interface BackupRestoreSectionProps {
  onExportBackup: () => void;
  onImportBackupFile: (file: File) => Promise<void>;
}

export const BackupRestoreSection: React.FC<BackupRestoreSectionProps> = ({
  onExportBackup,
  onImportBackupFile,
}) => {
  const { lang, tx } = useLanguage();
  const backupFileRef = useRef<HTMLInputElement>(null);

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
      <div className="flex items-start gap-3">
        <span className="w-7 h-7 rounded-full bg-slate-800 text-white font-mono text-xs font-extrabold flex items-center justify-center shrink-0 mt-0.5">
          3
        </span>
        <div>
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <HardDriveDownload className="w-4 h-4 text-slate-600" />
            <span>
              {tx(
                "Backup & Ripristino completo dell'app",
                'Full App Backup & Restore'
              )}
            </span>
          </h2>
          {lang === 'en' ? (
            <p className="text-xs text-slate-500 mt-0.5 max-w-2xl">
              Separate from Google Takeout: save all your work in <strong>Google Maps Trips Planner</strong> (lists, itineraries, Travel Group, and all Must-sees) into a single <code>.json</code> file to transfer it to another device or browser.
            </p>
          ) : (
            <p className="text-xs text-slate-500 mt-0.5 max-w-2xl">
              Diverso da Google Takeout: salva in un unico file <code>.json</code> l&apos;intero lavoro fatto in <strong>Google Maps Trips Planner</strong> (liste, itinerari, Travel Group e tutti i Must-see) per trasferirlo su un altro dispositivo o browser.
            </p>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0 flex-wrap">
        <button
          type="button"
          onClick={onExportBackup}
          className="h-9 px-3.5 rounded-lg bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 text-slate-600" />
          <span>{tx('Esporta Backup (.json)', 'Export Backup (.json)')}</span>
        </button>

        <input
          ref={backupFileRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) {
              await onImportBackupFile(file);
            }
          }}
        />
        <button
          type="button"
          onClick={() => backupFileRef.current?.click()}
          className="h-9 px-3.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
        >
          <FileJson className="w-3.5 h-3.5 text-slate-600" />
          <span>{tx('Ripristina Backup (.json)', 'Restore Backup (.json)')}</span>
        </button>
      </div>
    </section>
  );
};
