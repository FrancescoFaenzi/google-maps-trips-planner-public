import React, { useState, useEffect } from 'react';
import { X, Bookmark, Calendar, Download, Check } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';

interface SaveSnapshotModalProps {
  isOpen: boolean;
  mode: 'trip' | 'day';
  defaultName: string;
  subtitle: string;
  onClose: () => void;
  onConfirm: (payload: { name: string; note?: string; alsoExportJson: boolean }) => void;
}

export const SaveSnapshotModal: React.FC<SaveSnapshotModalProps> = ({
  isOpen,
  mode,
  defaultName,
  subtitle,
  onClose,
  onConfirm,
}) => {
  const { tx } = useLanguage();
  const [name, setName] = useState(defaultName);
  const [note, setNote] = useState('');
  const [alsoExportJson, setAlsoExportJson] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setName(defaultName);
      setNote('');
      setAlsoExportJson(false);
    }
  }, [isOpen, defaultName]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    onConfirm({
      name: trimmed.slice(0, 120),
      note: note.trim() ? note.trim().slice(0, 400) : undefined,
      alsoExportJson,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md shadow-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 border border-blue-200 flex items-center justify-center shrink-0">
              {mode === 'trip' ? <Bookmark className="w-4 h-4" /> : <Calendar className="w-4 h-4" />}
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-900 truncate">
                {mode === 'trip'
                  ? tx('Salva itinerario completo', 'Save full itinerary')
                  : tx('Salva singola giornata', 'Save single day')}
              </h3>
              <p className="text-[11px] text-slate-500 truncate">{subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div>
            <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1.5">
              {tx('Nome salvataggio', 'Save name')}
            </label>
            <input
              type="text"
              required
              autoFocus
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={
                mode === 'trip'
                  ? tx('Es. Parigi Primavera 2026', 'e.g. Paris Spring 2026')
                  : tx('Es. Parigi · Marais & Musei', 'e.g. Paris · Marais & Museums')
              }
              className="w-full px-3 py-2 text-sm font-medium text-slate-900 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1.5">
              {tx('Note opzionali', 'Optional notes')}
            </label>
            <textarea
              rows={2}
              maxLength={400}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={tx(
                'Es. Variante con museo la mattina e cena nel Marais...',
                'e.g. Option with morning museum and dinner in Marais...'
              )}
              className="w-full px-3 py-2 text-xs text-slate-800 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 resize-none"
            />
          </div>

          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={alsoExportJson}
              onChange={(e) => setAlsoExportJson(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-blue-600 cursor-pointer"
            />
            <Download className="w-3.5 h-3.5 text-slate-500" />
            <span>{tx('Scarica anche file backup .JSON', 'Also download .JSON backup file')}</span>
          </label>

          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-semibold text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              {tx('Annulla', 'Cancel')}
            </button>
            <button
              type="submit"
              disabled={!name.trim()}
              className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-2xs disabled:opacity-50 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>
                {mode === 'trip'
                  ? tx('Salva viaggio', 'Save trip')
                  : tx('Salva giornata', 'Save day')}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
