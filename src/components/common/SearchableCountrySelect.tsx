import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Globe, Search, Check, X } from 'lucide-react';
import {
  ALL_COUNTRIES,
  CountryOption,
  FEATURED_SOURCING_COUNTRY_CODES,
  resolveCanonicalCountry,
  searchCountries,
} from '../../utils/countries';

interface SearchableCountrySelectProps {
  id?: string;
  label?: string;
  description?: string;
  selectedCode?: string | null;
  selectedName?: string | null;
  onSelect: (country: { code: string; name: string }) => void;
  error?: string | null;
  required?: boolean;
  disabled?: boolean;
  placeholder?: string;
  testId?: string;
}

/**
 * Searchable ISO country dropdown. Strictly prevents arbitrary free-text entry —
 * users must choose a valid maintained country record storing both ISO code and name.
 */
export const SearchableCountrySelect: React.FC<SearchableCountrySelectProps> = ({
  id = 'preorder-sourcing-country',
  label = 'Sourcing Country',
  description = 'Select the country where this product will be sourced from.',
  selectedCode,
  selectedName,
  onSelect,
  error,
  required = true,
  disabled = false,
  placeholder = 'Search and select a country…',
  testId = 'sourcing-country-select',
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightIndex, setHighlightIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const selected = useMemo(
    () => resolveCanonicalCountry({ code: selectedCode, name: selectedName }),
    [selectedCode, selectedName]
  );

  const filtered = useMemo(() => searchCountries(query), [query]);

  useEffect(() => {
    setHighlightIndex(0);
  }, [query, open]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  useEffect(() => {
    if (open) {
      setTimeout(() => searchInputRef.current?.focus(), 20);
    }
  }, [open]);

  const handleChoose = (country: CountryOption) => {
    onSelect({ code: country.code, name: country.name });
    setOpen(false);
    setQuery('');
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      setQuery('');
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIndex((i) => Math.min(filtered.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIndex((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = filtered[highlightIndex];
      if (target) handleChoose(target);
    }
  };

  const showPopularHeader = !query.trim();
  const featuredCount = FEATURED_SOURCING_COUNTRY_CODES.length;

  return (
    <div ref={containerRef} className="relative space-y-1">
      <label htmlFor={id} className="block text-xs font-semibold text-[#24212B]">
        {label} {required && <span className="text-[#C53030]" aria-hidden="true">*</span>}
      </label>
      {description && (
        <p className="text-[11px] text-[#665E73] leading-snug">{description}</p>
      )}

      <button
        id={id}
        type="button"
        disabled={disabled}
        data-testid={testId}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-required={required}
        aria-invalid={Boolean(error)}
        onClick={() => !disabled && setOpen((v) => !v)}
        onKeyDown={handleKeyDown}
        className={`w-full flex items-center justify-between gap-2 rounded-xl border bg-white px-3 py-2.5 text-left text-xs min-h-[42px] transition-colors focus:outline-none focus:ring-2 focus:ring-[#D0BCFC]/60 focus:border-[#A981FF] disabled:opacity-60 disabled:cursor-not-allowed ${
          error ? 'border-[#C53030]' : open ? 'border-[#A981FF]' : 'border-[#EAE6F0]'
        }`}
      >
        <span className="flex items-center gap-2 min-w-0">
          <Globe className="w-4 h-4 text-[#5E3AB8] shrink-0" aria-hidden="true" />
          {selected ? (
            <span className="truncate font-medium text-[#24212B]">
              {selected.name}{' '}
              <span className="text-[#716B7B] font-normal">({selected.code})</span>
            </span>
          ) : (
            <span className="truncate text-[#8E8699]">{placeholder}</span>
          )}
        </span>
        <ChevronDown
          className={`w-4 h-4 text-[#665E73] shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Choose sourcing country"
          className="absolute z-50 left-0 right-0 mt-1 rounded-xl border border-[#D0BCFC] bg-white shadow-lg overflow-hidden"
        >
          <div className="p-2 border-b border-[#EAE6F0] bg-[#FAF8F4] flex items-center gap-2">
            <Search className="w-3.5 h-3.5 text-[#716B7B] shrink-0" aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="text"
              data-testid={`${testId}-search`}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={`Search ${ALL_COUNTRIES.length} countries (e.g. China, UK, UAE)…`}
              autoComplete="off"
              className="w-full bg-transparent text-xs text-[#24212B] placeholder:text-[#8E8699] focus:outline-none min-h-[28px]"
            />
            {query && (
              <button
                type="button"
                aria-label="Clear country search"
                onClick={() => setQuery('')}
                className="p-1 text-[#716B7B] hover:text-[#24212B]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <ul
            role="listbox"
            aria-label="Available countries"
            className="max-h-60 overflow-y-auto py-1 text-xs"
          >
            {filtered.length === 0 ? (
              <li className="px-3 py-3 text-[#716B7B] text-center">
                No matching country found. Select a valid country from the list.
              </li>
            ) : (
              filtered.map((country, idx) => {
                const isSelected = selected?.code === country.code;
                const isHighlighted = idx === highlightIndex;
                return (
                  <React.Fragment key={country.code}>
                    {showPopularHeader && idx === 0 && (
                      <li className="px-3 pt-1.5 pb-1 text-[10px] font-semibold uppercase tracking-wide text-[#5E3AB8]">
                        Popular Sourcing Countries
                      </li>
                    )}
                    {showPopularHeader && idx === featuredCount && (
                      <li className="px-3 pt-2.5 pb-1 mt-1 border-t border-[#EAE6F0] text-[10px] font-semibold uppercase tracking-wide text-[#716B7B]">
                        All Countries
                      </li>
                    )}
                    <li
                      role="option"
                      aria-selected={isSelected}
                      data-testid={`${testId}-option-${country.code}`}
                      onMouseEnter={() => setHighlightIndex(idx)}
                      onClick={() => handleChoose(country)}
                      className={`px-3 py-2 cursor-pointer flex items-center justify-between gap-2 min-h-[38px] ${
                        isSelected
                          ? 'bg-[#D0BCFC]/45 text-[#30102F] font-semibold'
                          : isHighlighted
                          ? 'bg-[#FAF8F4] text-[#24212B]'
                          : 'text-[#24212B]'
                      }`}
                    >
                      <span className="truncate">
                        {country.name}{' '}
                        <span className="text-[11px] text-[#716B7B] font-normal">
                          ({country.code})
                        </span>
                      </span>
                      {isSelected && (
                        <Check className="w-3.5 h-3.5 text-[#5E3AB8] shrink-0" aria-hidden="true" />
                      )}
                    </li>
                  </React.Fragment>
                );
              })
            )}
          </ul>
        </div>
      )}

      {error && (
        <p role="alert" className="text-[11px] font-medium text-[#C53030]">
          {error}
        </p>
      )}
    </div>
  );
};
