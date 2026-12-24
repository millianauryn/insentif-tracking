import { useState } from 'react';

// Combobox: type free text OR pick from the list. Panel opens directly below the
// input, with a searchbar on top of the option list (same UX as the cabang picker).
// options: [{ value, hint?, data? }] — hint shows right-aligned (e.g. position type),
// data is handed back as the third onChange argument when an option is picked.
// displayValue: searchable-select mode. Input shows displayValue; typing only
// filters, and onChange fires when an option is picked (not per keystroke).
// compact: tighter input and panel, for toolbars.
export default function ComboSelect({
  value,
  onChange,
  options,
  placeholder = 'Pilih atau ketik...',
  disabled = false,
  emptyHint = 'Tidak ada pilihan.',
  displayValue,
  compact = false,
  id,
  ariaLabel,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(null);
  const isSelect = displayValue !== undefined;
  const search = query ?? '';

  // Also match on the query without a trailing year, so "Februari 2027" still shows "Februari"
  const q = search.trim().toLowerCase();
  const qBase = q.replace(/\s+\d{4}$/, '');
  const filtered = options.filter((o) => {
    const v = String(o.value).toLowerCase();
    return v.includes(q) || (qBase !== q && v.includes(qBase));
  });

  // picked=true only when chosen from the list — lets callers tell "pick" from "free typing"
  const pick = (o) => {
    onChange(o.value, true, o);
    setOpen(false);
    setQuery(null);
  };

  return (
    <span
      className="relative block"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) { setOpen(false); setQuery(null); }
      }}
    >
      <input
        id={id}
        aria-label={ariaLabel}
        value={isSelect ? (query ?? displayValue) : value}
        onChange={(e) => {
          setOpen(true);
          if (isSelect) setQuery(e.target.value);
          else { setQuery(e.target.value); onChange(e.target.value); }
        }}
        onFocus={() => { setOpen(true); setQuery(null); }}
        onKeyDown={(e) => { if (e.key === 'Escape') { setOpen(false); setQuery(null); } }}
        disabled={disabled}
        placeholder={placeholder}
        autoComplete="off"
        aria-haspopup="listbox"
        aria-expanded={open}
        className={compact ? 'h-8 min-h-8 px-2.5 text-[12.5px]' : undefined}
      />
      {open && !disabled && (
        <span data-ui className={`absolute left-0 right-0 top-full z-20 block rounded-lg border border-slate-200 bg-white shadow-lg ${compact ? 'mt-0.5' : 'mt-1 rounded-xl'}`}>
          <span className={`block border-b border-slate-100 ${compact ? 'px-2 py-1' : 'px-3 py-2'}`}>
            <input
              value={search}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari..."
              disabled={disabled}
              aria-label="Cari pilihan"
              className={`w-full border-0 bg-transparent focus:outline-none disabled:cursor-not-allowed ${compact ? 'text-[12px]' : 'text-[13px]'}`}
            />
          </span>
          <span className={`block overflow-y-auto ${compact ? 'max-h-[180px]' : 'max-h-[220px]'}`} role="listbox">
            {filtered.map((o, i) => (
              <button
                key={`${o.value}-${i}`}
                type="button"
                role="option"
                aria-selected={o.value === value}
                onMouseDown={(e) => { e.preventDefault(); pick(o); }}
                className={`flex w-full items-center justify-between gap-2 text-left hover:bg-slate-50 ${compact ? 'px-2.5 py-1.5 text-[12.5px]' : 'px-3 py-2 text-[13px]'} ${o.value === value ? 'bg-[#F0F5F2]' : ''}`}
              >
                <span className="font-medium text-ink-900">{o.value}</span>
                {o.hint && <span className="text-[11px] text-ink-400">{o.hint}</span>}
              </button>
            ))}
            {!filtered.length && <span className="block px-3 py-3 text-[12px] text-ink-400">{emptyHint}</span>}
          </span>
        </span>
      )}
    </span>
  );
}
