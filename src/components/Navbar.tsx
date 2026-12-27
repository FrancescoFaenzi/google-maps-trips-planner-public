import React from 'react';
import {
  Map,
  Calendar,
  Table2,
  ListChecks,
  Users,
  Compass,
} from 'lucide-react';
import { FlagEN, FlagIT, useLanguage } from '../i18n/LanguageContext';

export type ActiveTab = 'map' | 'planner' | 'table' | 'places' | 'group';

interface NavbarProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  totalPlacesCount: number;
  activeAreaPlacesCount: number;
  tripTitle: string;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  onSelectTab,
  totalPlacesCount,
  activeAreaPlacesCount,
  tripTitle,
}) => {
  const { lang, setLang, tx, locale } = useLanguage();

  const tabs: { id: ActiveTab; label: string; icon: React.ReactNode; badge?: number }[] = [
    { id: 'map', label: tx('Mappa', 'Map'), icon: <Map className="w-4 h-4" /> },
    { id: 'planner', label: tx('Itinerario', 'Itinerary'), icon: <Calendar className="w-4 h-4" /> },
    { id: 'table', label: tx('Tabella', 'Table'), icon: <Table2 className="w-4 h-4" /> },
    {
      id: 'places',
      label: tx('Liste & Luoghi', 'Lists & Places'),
      icon: <ListChecks className="w-4 h-4" />,
      badge: totalPlacesCount,
    },
    { id: 'group', label: tx('Gruppo', 'Group'), icon: <Users className="w-4 h-4" /> },
  ];

  return (
    <header className="sticky top-0 z-40 w-full bg-white/95 backdrop-blur-md border-b border-slate-200 print:hidden">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
        {/* Left Zone: Brand & Active Scope */}
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0">
            <Compass className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <span className="font-bold text-slate-900 tracking-tight text-sm sm:text-base leading-none block truncate">
              Google Maps Trips Planner
            </span>
            <p className="text-[11px] text-slate-500 font-medium mt-0.5 truncate max-w-[180px] sm:max-w-[320px] tabular-nums">
              {tripTitle} · {activeAreaPlacesCount} {tx('nell’area', 'in area')}
            </p>
          </div>
        </div>

        {/* Right Zone: Navigation Tabs + Compact IT/EN Flag Toggle */}
        <div className="flex items-center gap-2.5 shrink-0">
          <nav className="hidden md:flex items-center gap-1 bg-slate-100/80 p-1 rounded-lg border border-slate-200/70 shrink-0">
            {tabs.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onSelectTab(tab.id)}
                  className={`flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    isActive
                      ? 'bg-white text-slate-900 shadow-2xs ring-1 ring-slate-200'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50'
                  }`}
                >
                  <span className={isActive ? 'text-blue-600' : 'text-slate-400'}>{tab.icon}</span>
                  <span>{tab.label}</span>
                  {tab.badge !== undefined && tab.badge > 0 && (
                    <span
                      className={`font-mono text-[11px] tabular-nums ${
                        isActive ? 'text-blue-600 font-bold' : 'text-slate-500'
                      }`}
                    >
                      {tab.badge.toLocaleString(locale)}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Compact IT / EN Flag Toggle */}
          <div
            role="group"
            aria-label={tx('Lingua dell’app', 'App language')}
            className="flex items-center bg-slate-100/80 p-0.5 rounded-lg border border-slate-200/80 shrink-0"
          >
            <button
              type="button"
              onClick={() => setLang('it')}
              aria-pressed={lang === 'it'}
              title="Italiano"
              className={`flex items-center gap-1.5 px-2 py-1.5 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                lang === 'it'
                  ? 'bg-white text-slate-900 shadow-2xs ring-1 ring-slate-200'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <FlagIT className="w-4 h-3" />
              <span className="hidden sm:inline">IT</span>
            </button>
            <button
              type="button"
              onClick={() => setLang('en')}
              aria-pressed={lang === 'en'}
              title="English"
              className={`flex items-center gap-1.5 px-2 py-1.5 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                lang === 'en'
                  ? 'bg-white text-slate-900 shadow-2xs ring-1 ring-slate-200'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <FlagEN className="w-4 h-3" />
              <span className="hidden sm:inline">EN</span>
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Navigation */}
      <div className="md:hidden flex items-center justify-around border-t border-slate-100 bg-white px-2 py-1.5">
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectTab(tab.id)}
              className={`flex flex-col items-center gap-0.5 py-1 px-2.5 rounded-lg text-[11px] font-semibold ${
                isActive ? 'text-blue-600 bg-blue-50/70' : 'text-slate-500'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>
    </header>
  );
};
