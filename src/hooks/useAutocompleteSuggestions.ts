import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';

export interface UseAutocompleteSuggestionsReturn {
  suggestions: google.maps.places.AutocompleteSuggestion[];
  isLoading: boolean;
  resetSession: () => void;
}

function serializeRequestOptions(
  opts: Partial<google.maps.places.AutocompleteRequest>
): string {
  try {
    return JSON.stringify(opts);
  } catch {
    return '';
  }
}

/**
 * Modern Places API (New) Autocomplete hook using AutocompleteSuggestion.fetchAutocompleteSuggestions
 * with AutocompleteSessionToken lifecycle management and reactive requestOptions (e.g. locationBias).
 */
export function useAutocompleteSuggestions(
  inputString: string,
  requestOptions: Partial<google.maps.places.AutocompleteRequest> = {}
): UseAutocompleteSuggestionsReturn {
  const placesLib = useMapsLibrary('places');
  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const latestOptionsRef = useRef(requestOptions);
  latestOptionsRef.current = requestOptions;

  const optionsKey = useMemo(() => serializeRequestOptions(requestOptions), [requestOptions]);

  const [suggestions, setSuggestions] = useState<google.maps.places.AutocompleteSuggestion[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    const trimmed = inputString.trim();
    if (!placesLib || trimmed.length < 2) {
      setSuggestions([]);
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;
        if (!sessionTokenRef.current) {
          sessionTokenRef.current = new AutocompleteSessionToken();
        }

        setIsLoading(true);
        const request: google.maps.places.AutocompleteRequest = {
          ...latestOptionsRef.current,
          input: trimmed,
          sessionToken: sessionTokenRef.current,
        };

        const res = await AutocompleteSuggestion.fetchAutocompleteSuggestions(request);
        if (!cancelled) {
          setSuggestions(res.suggestions || []);
          setIsLoading(false);
        }
      } catch (err) {
        if (!cancelled) {
          console.warn('Autocomplete suggestions error:', err);
          setSuggestions([]);
          setIsLoading(false);
        }
      }
    }, 240);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [placesLib, inputString, optionsKey]);

  const resetSession = useCallback(() => {
    sessionTokenRef.current = null;
    setSuggestions([]);
  }, []);

  return {
    suggestions,
    isLoading,
    resetSession,
  };
}
