'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { Filament } from '../../domain/entities/Filament';

interface FilamentPickerProps {
  id: string;
  filaments: Filament[];
  /** Filamento elegido; vacío = precio manual. */
  value?: string;
  onChange: (filamentId: string) => void;
  formatPrice: (value: number) => string;
}

interface PickerOption {
  /** '' es "Precio manual". */
  id: string;
  label: string;
}

const MANUAL_LABEL = 'Precio manual';

/** Sin tildes ni mayúsculas: "marrón" encuentra "marron" y viceversa. */
const normalize = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Selector de filamento con buscador: escribes parte del nombre y la lista
 * se filtra. Flechas para moverse, Enter para elegir, Escape para cerrar.
 */
export default function FilamentPicker({ id, filaments, value, onChange, formatPrice }: FilamentPickerProps) {
  const listId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const optionLabel = (filament: Filament) => `${filament.nombre} — ${formatPrice(filament.precioKg)}/kg`;
  const selected = filaments.find(f => f.id === value);
  const selectedLabel = selected
    ? optionLabel(selected)
    : filaments.length === 0 ? `${MANUAL_LABEL} (aún no tienes filamentos guardados)` : MANUAL_LABEL;

  // Cada palabra escrita debe aparecer en el nombre, en cualquier orden.
  const words = normalize(query).split(/\s+/).filter(Boolean);
  const matches = filaments.filter(f => {
    const name = normalize(f.nombre);
    return words.every(word => name.includes(word));
  });
  const options: PickerOption[] = [
    ...(words.length === 0 ? [{ id: '', label: MANUAL_LABEL }] : []),
    ...matches.map(f => ({ id: f.id, label: optionLabel(f) })),
  ];
  const active = Math.min(activeIndex, Math.max(options.length - 1, 0));

  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  const openList = () => {
    setQuery('');
    // Arranca sobre el que ya está elegido.
    const current = value ? filaments.findIndex(f => f.id === value) + 1 : 0;
    setActiveIndex(Math.max(current, 0));
    setOpen(true);
  };

  const choose = (option: PickerOption) => {
    onChange(option.id);
    setOpen(false);
    setQuery('');
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) { openList(); return; }
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActiveIndex((active + step + options.length) % Math.max(options.length, 1));
    } else if (event.key === 'Enter') {
      if (!open) return;
      event.preventDefault();
      if (options[active]) choose(options[active]);
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      setOpen(false);
      setQuery('');
    }
  };

  return (
    <div className="relative">
      <input
        id={id}
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && options[active] ? `${listId}-${active}` : undefined}
        autoComplete="off"
        value={open ? query : selectedLabel}
        placeholder={open ? `🔍 Buscar filamento… (${selectedLabel})` : undefined}
        onFocus={openList}
        onClick={() => { if (!open) openList(); }}
        onChange={e => { setQuery(e.target.value); setActiveIndex(0); setOpen(true); }}
        onBlur={() => { setOpen(false); setQuery(''); }}
        onKeyDown={handleKeyDown}
        className="w-full p-2 pr-8 border border-slate-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 text-sm focus:ring-2 focus:ring-blue-500 outline-none cursor-pointer focus:cursor-text"
      />
      <span aria-hidden="true" className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400">
        {open ? '▲' : '▼'}
      </span>

      {open && (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          className="absolute z-30 mt-1 w-full max-h-64 overflow-auto rounded-lg border border-slate-200 dark:border-gray-700 bg-white dark:bg-gray-900 py-1 text-sm shadow-xl"
        >
          {options.length === 0 ? (
            <li className="px-3 py-2 text-slate-500 dark:text-gray-400">No hay filamentos con “{query.trim()}”.</li>
          ) : options.map((option, index) => (
            <li
              key={option.id || 'manual'}
              id={`${listId}-${index}`}
              data-index={index}
              role="option"
              aria-selected={option.id === (value ?? '')}
              // mousedown en vez de click: así el input no pierde el foco antes de elegir.
              onMouseDown={e => { e.preventDefault(); choose(option); }}
              onMouseEnter={() => setActiveIndex(index)}
              className={`px-3 py-1.5 cursor-pointer ${index === active ? 'bg-blue-600 text-white' : 'text-slate-700 dark:text-gray-200'} ${option.id === (value ?? '') ? 'font-semibold' : ''}`}
            >
              {option.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
