import React from 'react';
import { InfoWindow } from '@vis.gl/react-google-maps';
import { CheckCircle2, ExternalLink, Globe, Home, Star } from 'lucide-react';
import { GroupMember, PlaceRole, SavedPlace } from '../../types/trip';
import { RouteVisualSegment } from '../../utils/mapRoutes';
import { getAnchorKindLabel } from '../../utils/anchors';
import { getPlaceVoteStatus } from '../../utils/tripOptimizer';
import {
  localizeAnchorKind,
  localizeCategoryLabel,
  localizeRoleLabel,
  useLanguage,
} from '../../i18n/LanguageContext';
import { GroupedAnchorPin, getRouteModeBadgeMeta } from './MapControllers';

export interface ItineraryStopMeta {
  dayNumber: number;
  stopIndex: number;
  color: string;
  arrivalTime: string;
  departureTime: string;
  isHypothesis: boolean;
}

interface MapInfoWindowsProps {
  selectedSegment: RouteVisualSegment | null;
  onCloseSegment: () => void;
  selectedAnchorPin: GroupedAnchorPin | null;
  onCloseAnchorPin: () => void;
  selectedPlace: SavedPlace | null;
  onClosePlace: () => void;
  itineraryStopDict: Record<string, ItineraryStopMeta>;
  members: GroupMember[];
  onChangePlaceRole: (placeId: string, newRole: PlaceRole) => void;
  onVote: (placeId: string, memberId: string, vote: 'yes' | 'no' | 'neutral') => void;
}

export const MapInfoWindows: React.FC<MapInfoWindowsProps> = ({
  selectedSegment,
  onCloseSegment,
  selectedAnchorPin,
  onCloseAnchorPin,
  selectedPlace,
  onClosePlace,
  itineraryStopDict,
  members,
  onChangePlaceRole,
  onVote,
}) => {
  const { lang, tx } = useLanguage();

  return (
    <>
      {/* Interactive Segment Detail InfoWindow */}
      {selectedSegment && (
        <InfoWindow
          position={selectedSegment.midpoint}
          onCloseClick={onCloseSegment}
          pixelOffset={[0, -14]}
        >
          <div className="w-60 p-1 text-slate-900 font-sans text-xs">
            <div className="flex items-center gap-1.5 font-bold mb-1">
              <span
                className="w-5 h-5 rounded-full flex items-center justify-center shrink-0"
                style={{ backgroundColor: selectedSegment.color }}
              >
                {getRouteModeBadgeMeta(selectedSegment.visualMode, lang).icon}
              </span>
              <span>
                {getRouteModeBadgeMeta(selectedSegment.visualMode, lang).label}
                {selectedSegment.lineShortName
                  ? tx(
                      ` · Linea ${selectedSegment.lineShortName}`,
                      ` · Line ${selectedSegment.lineShortName}`
                    )
                  : ''}
              </span>
            </div>
            {selectedSegment.lineName && (
              <p className="text-[11px] text-slate-600 mb-1">{selectedSegment.lineName}</p>
            )}
            <p className="text-[11px] text-slate-700 font-medium">
              {selectedSegment.fromTitle} → {selectedSegment.toTitle}
            </p>
            {selectedSegment.departureStop && selectedSegment.arrivalStop && (
              <p className="text-[11px] text-slate-600 mt-1 bg-slate-50 border border-slate-200 rounded px-2 py-1">
                {selectedSegment.departureStop} → {selectedSegment.arrivalStop}
                {selectedSegment.stopCount
                  ? tx(
                      ` (${selectedSegment.stopCount} fermate)`,
                      ` (${selectedSegment.stopCount} stops)`
                    )
                  : ''}
              </p>
            )}
            <div className="mt-1.5 flex items-center gap-2 font-mono text-[11px] text-slate-700 tabular-nums">
              <span className="font-bold">{selectedSegment.durationMinutes} min</span>
              <span className="text-slate-300">·</span>
              <span>
                {selectedSegment.distanceMeters >= 1000
                  ? `${(selectedSegment.distanceMeters / 1000).toFixed(1)} km`
                  : `${selectedSegment.distanceMeters} m`}
              </span>
            </div>
          </div>
        </InfoWindow>
      )}

      {/* Dedicated Anchor Pin InfoWindow */}
      {selectedAnchorPin && (
        <InfoWindow
          position={{ lat: selectedAnchorPin.lat, lng: selectedAnchorPin.lng }}
          onCloseClick={onCloseAnchorPin}
          pixelOffset={[0, -18]}
        >
          <div className="w-64 p-1 text-slate-900 font-sans text-xs">
            <div className="flex items-center gap-1.5 font-bold text-slate-900">
              <Home className="w-3.5 h-3.5 text-slate-700 shrink-0" />
              <span className="truncate">{selectedAnchorPin.title}</span>
            </div>
            {selectedAnchorPin.address && (
              <p className="text-[11px] text-slate-500 mt-1 leading-snug">
                {selectedAnchorPin.address}
              </p>
            )}
            <div className="mt-2 space-y-1 border-t border-slate-100 pt-2">
              {selectedAnchorPin.roles.map((r, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between gap-2 text-[11px] text-slate-700"
                >
                  <span className="font-semibold">
                    {tx(`G${r.dayNumber}`, `D${r.dayNumber}`)} ·{' '}
                    {lang === 'en' ? localizeAnchorKind(r.kind, lang) : getAnchorKindLabel(r.kind)}
                  </span>
                  <span className="font-mono font-bold text-slate-900 tabular-nums">
                    {r.kind === 'midday_break'
                      ? `${r.arrivalTime}–${r.departureTime}`
                      : r.arrivalTime}
                  </span>
                </div>
              ))}
            </div>
            {selectedAnchorPin.googleMapsUrl && (
              <div className="mt-2 pt-2 border-t border-slate-100 flex justify-end">
                <a
                  href={selectedAnchorPin.googleMapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-800"
                >
                  <span>{tx('Apri Maps', 'Open Maps')}</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            )}
          </div>
        </InfoWindow>
      )}

      {/* Rich Place InfoWindow */}
      {selectedPlace && (
        <InfoWindow
          position={{ lat: selectedPlace.lat, lng: selectedPlace.lng }}
          onCloseClick={onClosePlace}
          pixelOffset={[0, -22]}
        >
          <div className="w-72 p-1 text-slate-900 font-sans">
            {itineraryStopDict[selectedPlace.id] && (
              <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold text-slate-700">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{
                    backgroundColor: itineraryStopDict[selectedPlace.id].isHypothesis
                      ? '#d97706'
                      : itineraryStopDict[selectedPlace.id].color,
                  }}
                />
                <span>
                  {tx(
                    `Giorno ${itineraryStopDict[selectedPlace.id].dayNumber}`,
                    `Day ${itineraryStopDict[selectedPlace.id].dayNumber}`
                  )}
                </span>
                <span className="text-slate-300">·</span>
                <span>
                  {itineraryStopDict[selectedPlace.id].isHypothesis
                    ? tx('Ipotesi', 'Option')
                    : tx(
                        `Tappa #${itineraryStopDict[selectedPlace.id].stopIndex}`,
                        `Stop #${itineraryStopDict[selectedPlace.id].stopIndex}`
                      )}
                </span>
                <span className="text-slate-300">·</span>
                <span className="font-mono tabular-nums text-slate-600">
                  {itineraryStopDict[selectedPlace.id].arrivalTime}–
                  {itineraryStopDict[selectedPlace.id].departureTime}
                </span>
              </div>
            )}
            <div className="flex items-start justify-between gap-2">
              <h4 className="text-sm font-bold leading-snug">{selectedPlace.title}</h4>
              {selectedPlace.rating && (
                <span className="font-mono text-xs font-bold text-amber-600 shrink-0 tabular-nums">
                  {selectedPlace.rating.toFixed(1)}★
                </span>
              )}
            </div>

            {selectedPlace.address && (
              <p className="text-[11px] text-slate-500 mt-1 leading-snug">
                {selectedPlace.address}
              </p>
            )}

            <div className="mt-2 flex flex-wrap gap-1">
              {(selectedPlace.listNames || []).map((ln) => (
                <span
                  key={ln}
                  className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200"
                >
                  {ln}
                </span>
              ))}
              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                {lang === 'en'
                  ? localizeCategoryLabel(selectedPlace.category, lang)
                  : selectedPlace.category}
              </span>
            </div>

            {selectedPlace.note && (
              <p className="mt-2 text-[11px] text-slate-700 bg-amber-50/70 border border-amber-200/80 rounded p-1.5">
                {tx('Nota:', 'Note:')} {selectedPlace.note}
              </p>
            )}

            {selectedPlace.openingHoursText && selectedPlace.openingHoursText.length > 0 && (
              <div className="mt-2 text-[10px] text-slate-600 bg-slate-50 rounded p-1.5 border border-slate-200">
                <div className="font-semibold text-slate-800 flex items-center gap-1 mb-0.5">
                  <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                  <span>{tx('Orari verificati', 'Verified hours')}</span>
                </div>
                <p className="line-clamp-2">{selectedPlace.openingHoursText.slice(0, 2).join(' · ')}</p>
              </div>
            )}

            {/* Role quick-override */}
            <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
              <label className="text-[10px] font-semibold text-slate-500 uppercase">
                {tx('Ruolo:', 'Role:')}
              </label>
              <select
                value={selectedPlace.role}
                onChange={(e) => onChangePlaceRole(selectedPlace.id, e.target.value as PlaceRole)}
                className="text-[11px] font-semibold border border-slate-200 rounded px-1.5 py-0.5 bg-white"
              >
                <option value="attraction">{localizeRoleLabel('attraction', lang)}</option>
                <option value="food">{localizeRoleLabel('food', lang)}</option>
                <option value="lodging">{localizeRoleLabel('lodging', lang)}</option>
                <option value="logistics">{localizeRoleLabel('logistics', lang)}</option>
                <option value="utility">{localizeRoleLabel('utility', lang)}</option>
              </select>
            </div>

            {/* Group vote shortcut synchronized with Itinerary & Saved Places */}
            {members[0] &&
              (() => {
                const currentVoteStatus = getPlaceVoteStatus(selectedPlace, members);
                const isMustSee = currentVoteStatus === 'must_see';
                const isSkip = currentVoteStatus === 'skip';
                return (
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold text-slate-500">
                      {tx('Priorità:', 'Priority:')}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          onVote(selectedPlace.id, members[0].id, isMustSee ? 'neutral' : 'yes')
                        }
                        className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded border cursor-pointer transition-colors ${
                          isMustSee
                            ? 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-emerald-300 hover:text-emerald-700'
                        }`}
                      >
                        <Star className={`w-3 h-3 ${isMustSee ? 'fill-current' : ''}`} />
                        <span>Must-see</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onVote(selectedPlace.id, members[0].id, isSkip ? 'neutral' : 'no')
                        }
                        className={`px-2 py-0.5 text-[11px] font-semibold rounded border cursor-pointer transition-colors ${
                          isSkip
                            ? 'bg-rose-600 text-white border-rose-600 hover:bg-rose-700'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-rose-300 hover:text-rose-700'
                        }`}
                      >
                        {tx('Salta', 'Skip')}
                      </button>
                    </div>
                  </div>
                );
              })()}

            <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between gap-2 flex-wrap">
              {selectedPlace.websiteUrl && (
                <a
                  href={selectedPlace.websiteUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-900"
                >
                  <Globe className="w-3 h-3" />
                  <span>{tx('Sito ufficiale', 'Official website')}</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
              {selectedPlace.googleMapsUrl && (
                <a
                  href={selectedPlace.googleMapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-800 ml-auto"
                >
                  <span>{tx('Apri Maps', 'Open Maps')}</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
};
