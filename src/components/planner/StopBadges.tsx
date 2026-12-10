import React from 'react';
import {
  AlertTriangle,
  Car,
  CheckCircle2,
  Coffee,
  Footprints,
  Landmark,
  MapPin,
  Navigation,
  Plane,
  ShoppingBag,
  Train,
  Trees,
  Utensils,
  Wine,
  XCircle,
} from 'lucide-react';
import { ItineraryStop } from '../../types/trip';
import { AppLanguage, localizeOpeningSummary } from '../../i18n/LanguageContext';

export function getTransitIcon(mode: string): React.ReactNode {
  switch (mode) {
    case 'WALK':
      return <Footprints className="w-3.5 h-3.5 text-emerald-600" />;
    case 'METRO':
    case 'TRANSIT':
      return <Train className="w-3.5 h-3.5 text-blue-600" />;
    case 'TAXI':
      return <Car className="w-3.5 h-3.5 text-amber-500" />;
    case 'TRAIN':
      return <Train className="w-3.5 h-3.5 text-indigo-600" />;
    case 'RENT_CAR':
      return <Car className="w-3.5 h-3.5 text-orange-600" />;
    case 'PRIVATE_CAR':
      return <Car className="w-3.5 h-3.5 text-purple-600" />;
    case 'AIRPLANE':
      return <Plane className="w-3.5 h-3.5 text-sky-600" />;
    default:
      return <Navigation className="w-3.5 h-3.5 text-slate-500" />;
  }
}

export function getMealBadge(
  slot: 'breakfast' | 'lunch' | 'aperitivo' | 'dinner' | undefined,
  lang: AppLanguage
): React.ReactNode {
  if (!slot) return null;
  const isEn = lang === 'en';
  switch (slot) {
    case 'breakfast':
      return (
        <span className="flex items-center gap-1 text-[11px] font-bold text-amber-800 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200">
          <Coffee className="w-3 h-3 text-amber-600" />
          <span>{isEn ? 'Breakfast & Coffee' : 'Colazione & Caffè'}</span>
        </span>
      );
    case 'lunch':
      return (
        <span className="flex items-center gap-1 text-[11px] font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
          <Utensils className="w-3 h-3 text-emerald-600" />
          <span>{isEn ? 'Lunch' : 'Pranzo'}</span>
        </span>
      );
    case 'aperitivo':
      return (
        <span className="flex items-center gap-1 text-[11px] font-bold text-purple-800 bg-purple-50 px-2 py-0.5 rounded-md border border-purple-200">
          <Wine className="w-3 h-3 text-purple-600" />
          <span>{isEn ? 'Aperitivo & Wine' : 'Aperitivo & Vino'}</span>
        </span>
      );
    case 'dinner':
      return (
        <span className="flex items-center gap-1 text-[11px] font-bold text-rose-800 bg-rose-50 px-2 py-0.5 rounded-md border border-rose-200">
          <Utensils className="w-3 h-3 text-rose-600" />
          <span>{isEn ? 'Dinner' : 'Cena'}</span>
        </span>
      );
  }
  return null;
}

export function getStopCategoryBadge(stop: ItineraryStop, lang: AppLanguage): React.ReactNode {
  if (stop.mealSlot) return getMealBadge(stop.mealSlot, lang);
  const isEn = lang === 'en';
  const cat = stop.place.category;
  if (cat === 'Culture & Museum' || stop.place.customIcon === 'museum') {
    return (
      <span className="flex items-center gap-1 text-[11px] font-bold text-purple-800 bg-purple-50 px-2 py-0.5 rounded-md border border-purple-200">
        <Landmark className="w-3 h-3 text-purple-600" />
        <span>{isEn ? 'Museum & Culture' : 'Museo & Cultura'}</span>
      </span>
    );
  }
  if (
    cat === 'Shopping & Nightlife' ||
    (stop.place.tags || []).some((t) => /shop|boutique|market/i.test(t))
  ) {
    return (
      <span className="flex items-center gap-1 text-[11px] font-bold text-indigo-800 bg-indigo-50 px-2 py-0.5 rounded-md border border-indigo-200">
        <ShoppingBag className="w-3 h-3 text-indigo-600" />
        <span>{isEn ? 'Shops & Markets' : 'Negozi & Mercati'}</span>
      </span>
    );
  }
  if (cat === 'Nature & Outdoors' || cat === 'Viewpoint') {
    return (
      <span className="flex items-center gap-1 text-[11px] font-bold text-teal-800 bg-teal-50 px-2 py-0.5 rounded-md border border-teal-200">
        <Trees className="w-3 h-3 text-teal-600" />
        <span>{isEn ? 'Nature & Views' : 'Natura & Panorama'}</span>
      </span>
    );
  }
  return (
    <span className="flex items-center gap-1 text-[11px] font-bold text-blue-800 bg-blue-50 px-2 py-0.5 rounded-md border border-blue-200">
      <MapPin className="w-3 h-3 text-blue-600" />
      <span>{isEn ? 'Landmark & Sight' : 'Monumento & Attrazione'}</span>
    </span>
  );
}

export function getOpeningStatusBadge(stop: ItineraryStop, lang: AppLanguage): React.ReactNode {
  const isEn = lang === 'en';
  const summary = stop.openingSummary ? localizeOpeningSummary(stop.openingSummary, lang) : '';
  if (stop.openingStatus === 'open') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
        <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
        <span>{summary || (isEn ? 'Open' : 'Aperto')}</span>
      </span>
    );
  }
  if (stop.openingStatus === 'closed') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-800 bg-rose-50 px-2 py-0.5 rounded-md border border-rose-200">
        <XCircle className="w-3 h-3 text-rose-600 shrink-0" />
        <span>{summary || (isEn ? 'Closed / Out of hours' : 'Chiuso / Fuori orario')}</span>
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-800 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200"
      title={
        isEn
          ? 'Official hours are unavailable on Google Maps for this place: verify before going'
          : 'Orari ufficiali non disponibili su Google Maps per questo luogo: verifica prima di andare'
      }
    >
      <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
      <span>{summary || (isEn ? 'Hours not verified' : 'Orari non verificati')}</span>
    </span>
  );
}
