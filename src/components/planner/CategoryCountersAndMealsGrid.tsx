import React from 'react';
import { Minus, Plus } from 'lucide-react';
import { DailyPaceConfig } from '../../types/trip';
import { MealWindowAvailability } from '../../utils/timeWindow';
import { AppLanguage, useLanguage } from '../../i18n/LanguageContext';

export type MealWindowField =
  | 'includeBreakfastWindow'
  | 'includeLunchWindow'
  | 'includeAperitivoWindow'
  | 'includeDinnerWindow';

export interface MealWindowFlags {
  includeBreakfastWindow: boolean;
  includeLunchWindow: boolean;
  includeAperitivoWindow: boolean;
  includeDinnerWindow: boolean;
}

export function formatCategoriesAndMealsSummary(
  pace: DailyPaceConfig,
  meals: MealWindowFlags,
  availability: MealWindowAvailability,
  lang: AppLanguage
): string {
  const isEn = lang === 'en';
  const catParts: string[] = [];
  if (pace.museumsPerDay > 0) catParts.push(`${isEn ? 'Museums' : 'Musei'} ${pace.museumsPerDay}`);
  if (pace.monumentsPerDay > 0) catParts.push(`${isEn ? 'Monuments' : 'Monumenti'} ${pace.monumentsPerDay}`);
  if (pace.restaurantsPerDay > 0) catParts.push(`${isEn ? 'Restaurants' : 'Ristoranti'} ${pace.restaurantsPerDay}`);
  if (pace.cafesPerDay > 0) catParts.push(`${isEn ? 'Cafes' : 'Caffè'} ${pace.cafesPerDay}`);
  if (pace.barsPerDay > 0) catParts.push(`${isEn ? 'Bars' : 'Bar'} ${pace.barsPerDay}`);
  if (pace.shopsPerDay > 0) catParts.push(`${isEn ? 'Shops' : 'Negozi'} ${pace.shopsPerDay}`);
  if (pace.naturePerDay > 0) catParts.push(`${isEn ? 'Parks' : 'Parchi'} ${pace.naturePerDay}`);

  const mealParts: string[] = [];
  if (availability.breakfast && meals.includeBreakfastWindow) {
    mealParts.push(isEn ? 'Breakfast' : 'Colazione');
  }
  if (availability.lunch && meals.includeLunchWindow) {
    mealParts.push(isEn ? 'Lunch' : 'Pranzo');
  }
  if (availability.aperitivo && meals.includeAperitivoWindow) {
    mealParts.push('Aperitivo');
  }
  if (availability.dinner && meals.includeDinnerWindow) {
    mealParts.push(isEn ? 'Dinner' : 'Cena');
  }

  const left =
    catParts.length > 0
      ? catParts.join(' · ')
      : isEn
      ? 'No target categories'
      : 'Nessuna categoria';
  const right =
    mealParts.length > 0
      ? `${isEn ? 'Meals' : 'Pasti'}: ${mealParts.join(', ')}`
      : isEn
      ? 'No meal windows'
      : 'Nessun pasto';

  return `${left}  |  ${right}`;
}

interface CategoryCountersAndMealsGridProps {
  scopeLabel: string;
  paceConfig: DailyPaceConfig;
  meals: MealWindowFlags;
  mealAvailability: MealWindowAvailability;
  startTime: string;
  endTime: string;
  onChangeCategory: (key: keyof DailyPaceConfig, delta: number, maxVal: number) => void;
  onToggleMeal: (field: MealWindowField, checked: boolean) => void;
}

export const CategoryCountersAndMealsGrid: React.FC<CategoryCountersAndMealsGridProps> = ({
  scopeLabel,
  paceConfig,
  meals,
  mealAvailability,
  startTime,
  endTime,
  onChangeCategory,
  onToggleMeal,
}) => {
  const { tx } = useLanguage();

  const categories = [
    {
      key: 'museumsPerDay' as const,
      emoji: '🏛️',
      label: tx('Musei', 'Museums'),
      sub: tx('Arte & Collezioni', 'Art & Collections'),
      dur: '~2h',
      color: 'text-purple-900',
      max: 4,
    },
    {
      key: 'monumentsPerDay' as const,
      emoji: '📸',
      label: tx('Monumenti', 'Monuments'),
      sub: tx('Luoghi storici', 'Historic Landmarks'),
      dur: '~1h',
      color: 'text-blue-900',
      max: 5,
    },
    {
      key: 'restaurantsPerDay' as const,
      emoji: '🍽️',
      label: tx('Ristoranti', 'Restaurants'),
      sub: tx('Pranzo & Cena', 'Lunch & Dinner'),
      dur: '~75m',
      color: 'text-emerald-900',
      max: 4,
    },
    {
      key: 'cafesPerDay' as const,
      emoji: '☕',
      label: tx('Caffè', 'Cafes'),
      sub: tx('Caffè & Pasticceria', 'Coffee & Pastries'),
      dur: '~35m',
      color: 'text-amber-900',
      max: 3,
    },
    {
      key: 'barsPerDay' as const,
      emoji: '🍷',
      label: tx('Bar & Vino', 'Drinks & Bars'),
      sub: tx('Vino & Aperitivo', 'Wine & Aperitivo'),
      dur: '~55m',
      color: 'text-rose-900',
      max: 3,
    },
    {
      key: 'shopsPerDay' as const,
      emoji: '🛍️',
      label: tx('Negozi', 'Shops'),
      sub: tx('Boutique & Mercati', 'Boutiques & Markets'),
      dur: '~60m',
      color: 'text-indigo-900',
      max: 3,
    },
    {
      key: 'naturePerDay' as const,
      emoji: '🌳',
      label: tx('Parchi', 'Parks'),
      sub: tx('Giardini & Panorami', 'Gardens & Overlooks'),
      dur: '~60m',
      color: 'text-teal-900',
      max: 3,
    },
  ];

  const mealRows = [
    {
      key: 'breakfast' as const,
      field: 'includeBreakfastWindow' as const,
      checked: meals.includeBreakfastWindow,
      available: mealAvailability.breakfast,
      label: tx('🥐 Colazione & Caffè (~08:30)', '🥐 Breakfast & Coffee (~08:30)'),
    },
    {
      key: 'lunch' as const,
      field: 'includeLunchWindow' as const,
      checked: meals.includeLunchWindow,
      available: mealAvailability.lunch,
      label: tx('🍽️ Pranzo (~12:30)', '🍽️ Midday Lunch (~12:30)'),
    },
    {
      key: 'aperitivo' as const,
      field: 'includeAperitivoWindow' as const,
      checked: meals.includeAperitivoWindow,
      available: mealAvailability.aperitivo,
      label: tx('🍷 Aperitivo & Drink (~17:45)', '🍷 Aperitivo & Drinks (~17:45)'),
    },
    {
      key: 'dinner' as const,
      field: 'includeDinnerWindow' as const,
      checked: meals.includeDinnerWindow,
      available: mealAvailability.dinner,
      label: tx('🍽️ Cena (~19:30)', '🍽️ Course Dinner (~19:30)'),
    },
  ];

  return (
    <div>
      {/* 7 Category Steppers */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
        {categories.map((cat) => {
          const val = paceConfig[cat.key];
          return (
            <div
              key={cat.key}
              className="p-3 bg-white border border-slate-200 rounded-xl flex flex-col justify-between"
            >
              <div className="flex items-center justify-between text-xs text-slate-600 mb-1">
                <div className={`flex items-center gap-1 font-bold ${cat.color}`}>
                  <span>{cat.emoji}</span>
                  <span>{cat.label}</span>
                </div>
                <span className="text-[10px] text-slate-400 font-mono tabular-nums">{cat.dur}</span>
              </div>
              <span className="text-[11px] text-slate-500 line-clamp-1 mb-2">{cat.sub}</span>
              <div className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-lg p-1">
                <button
                  type="button"
                  onClick={() => onChangeCategory(cat.key, -1, cat.max)}
                  disabled={val <= 0}
                  aria-label={`${cat.label} -1`}
                  className="w-6 h-6 rounded flex items-center justify-center text-slate-600 hover:bg-white disabled:opacity-30 cursor-pointer"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <span className="font-mono font-bold text-sm text-slate-900 tabular-nums">
                  {val}
                </span>
                <button
                  type="button"
                  onClick={() => onChangeCategory(cat.key, 1, cat.max)}
                  disabled={val >= cat.max}
                  aria-label={`${cat.label} +1`}
                  className="w-6 h-6 rounded flex items-center justify-center text-slate-600 hover:bg-white disabled:opacity-30 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Scheduled Meal Windows */}
      <div className="mt-3 pt-3 border-t border-slate-200/70 flex flex-wrap items-center gap-3.5 text-xs font-semibold text-slate-700">
        <span className="text-[11px] font-bold text-slate-500">
          {tx('Fasce pasti', 'Meal windows')} ({scopeLabel}):
        </span>
        {mealRows.map((meal) => (
          <label
            key={meal.key}
            className={`flex items-center gap-1.5 ${
              meal.available
                ? 'cursor-pointer hover:text-slate-900'
                : 'opacity-55 cursor-not-allowed text-slate-400'
            }`}
            title={
              meal.available
                ? undefined
                : tx(
                    `Escluso automaticamente dalla fascia ${startTime}–${endTime}: si riattiverà se allarghi la fascia oraria.`,
                    `Automatically excluded by window ${startTime}–${endTime}: re-enables if you widen the time window.`
                  )
            }
          >
            <input
              type="checkbox"
              checked={meal.available ? meal.checked : false}
              disabled={!meal.available}
              onChange={(e) => onToggleMeal(meal.field, e.target.checked)}
              className="w-3.5 h-3.5 text-blue-600 rounded border-slate-300 cursor-pointer disabled:cursor-not-allowed"
            />
            <span>{meal.label}</span>
            {!meal.available && (
              <span className="text-[11px] font-normal text-slate-400">
                · {tx('Fuori fascia', 'Outside window')}
              </span>
            )}
          </label>
        ))}
      </div>
    </div>
  );
};
