import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { DB_KEYS, dbSet } from './utils/localDb';
import { getStoredLanguage } from './i18n/LanguageContext';
import './index.css';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, errorMessage: '' };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const isEn = getStoredLanguage() === 'en';
    const fallback = isEn ? 'Unknown error' : 'Errore sconosciuto';
    const msg = error instanceof Error ? error.message : String(error || fallback);
    return { hasError: true, errorMessage: msg };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo) {
    console.error('AppErrorBoundary caught runtime error:', error, info.componentStack);
  }

  handleResetTripState = async () => {
    try {
      await Promise.all([dbSet(DB_KEYS.TRIP_CONFIG, null), dbSet(DB_KEYS.ITINERARIES, [])]);
    } catch {
      // ignore IndexedDB cleanup failure
    }
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      const isEn = getStoredLanguage() === 'en';
      return (
        <div className="min-h-screen bg-slate-50 text-slate-900 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-4">
            <h1 className="text-base font-bold text-slate-900">
              {isEn
                ? 'An error occurred while loading'
                : 'Si è verificato un errore durante il caricamento'}
            </h1>
            <p className="text-xs text-slate-600 leading-relaxed">
              {isEn
                ? 'Try reloading the page. If the issue persists after an update, you can reset the itinerary settings while keeping all your saved places.'
                : "Prova a ricaricare la pagina. Se il problema persiste dopo un aggiornamento, puoi ripristinare le impostazioni dell'itinerario mantenendo tutti i tuoi luoghi salvati."}
            </p>
            {this.state.errorMessage && (
              <div className="text-[11px] font-mono text-rose-800 bg-rose-50 border border-rose-200 rounded-lg p-2.5 break-words">
                {this.state.errorMessage}
              </div>
            )}
            <div className="flex items-center gap-2 pt-1 flex-wrap">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer transition-colors"
              >
                {isEn ? 'Reload page' : 'Ricarica pagina'}
              </button>
              <button
                type="button"
                onClick={() => void this.handleResetTripState()}
                className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg cursor-pointer transition-colors"
              >
                {isEn
                  ? 'Reset itinerary (keep saved places)'
                  : 'Ripristina itinerario (mantieni luoghi)'}
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <AppErrorBoundary>
    <App />
  </AppErrorBoundary>
);
