import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { AppLanguage, getStoredLanguage } from '../i18n/LanguageContext';

interface TabErrorBoundaryProps {
  tabNameIt: string;
  tabNameEn: string;
  lang?: AppLanguage;
  children: React.ReactNode;
}

interface TabErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

/**
 * Per-tab React ErrorBoundary so an unexpected runtime failure inside one tab
 * (e.g., MapView, TripPlannerView, SavedPlacesView, GroupRosterView) never
 * crashes the entire workspace or blocks access to other tabs.
 */
export class TabErrorBoundary extends React.Component<
  TabErrorBoundaryProps,
  TabErrorBoundaryState
> {
  state: TabErrorBoundaryState = { hasError: false, errorMessage: '' };

  static getDerivedStateFromError(error: Error): TabErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected error',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error(`[TabErrorBoundary:${this.props.tabNameEn}]`, error, info);
  }

  private handleReset = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const activeLang = this.props.lang || getStoredLanguage();
    const isEn = activeLang === 'en';
    const tabTitle = isEn ? this.props.tabNameEn : this.props.tabNameIt;

    return (
      <div className="flex-1 flex items-center justify-center p-6 bg-slate-50">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl shadow-sm p-6 text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h3 className="text-base font-bold text-slate-900">
              {isEn
                ? `Something went wrong in ${tabTitle}`
                : `Si è verificato un errore nella scheda ${tabTitle}`}
            </h3>
            <p className="text-xs text-slate-500">
              {isEn
                ? 'Your saved places, lists, and itineraries are safe. You can retry this view or switch to another tab.'
                : 'I tuoi luoghi salvati, le liste e gli itinerari sono al sicuro. Puoi riprovare questa vista o cambiare scheda.'}
            </p>
            {this.state.errorMessage && (
              <p className="text-[11px] font-mono text-rose-700 bg-rose-50 border border-rose-100 rounded-lg px-2.5 py-1.5 break-words mt-2">
                {this.state.errorMessage}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={this.handleReset}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {isEn ? 'Retry tab' : 'Riprova scheda'}
          </button>
        </div>
      </div>
    );
  }
}
