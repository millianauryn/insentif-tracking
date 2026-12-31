import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { CheckCircle2, AlertTriangle, Info, X } from 'lucide-react';

const ToastContext = createContext(() => {});

// Gabungan daftar toast: pesan identik tidak ditumpuk (aksi berulang cepat,
// mis. hapus banyak baris di Data Master), dan maksimal `max` toast tampil.
export function gabungToast(list, baru, max = 3) {
  if (list.some((x) => x.type === baru.type && x.message === baru.message)) return list;
  const next = [...list, baru];
  return next.length > max ? next.slice(next.length - max) : next;
}

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const timersRef = useRef(new Map());
  const toastsRef = useRef([]);
  useEffect(() => { toastsRef.current = toasts; }, [toasts]);

  const DURASI = { error: 5000, success: 4200, info: 4200 };

  const hapus = useCallback((id) => {
    timersRef.current.delete(id);
    setToasts((t) => t.filter((x) => x.id !== id));
  }, []);

  const push = useCallback((type, message) => {
    const durasi = DURASI[type] || DURASI.info;
    const existing = toastsRef.current.find((x) => x.type === type && x.message === message);
    if (existing) {
      // Pesan sama masih tampil: perpanjang umurnya, jangan tambah baris baru.
      const lama = timersRef.current.get(existing.id);
      if (lama) clearTimeout(lama);
      timersRef.current.set(existing.id, setTimeout(() => hapus(existing.id), durasi));
      return;
    }
    const id = Math.random().toString(36).slice(2);
    timersRef.current.set(id, setTimeout(() => hapus(id), durasi));
    setToasts((t) => gabungToast(t, { id, type, message }));
  }, [hapus]);

  const icons = {
    success: <CheckCircle2 size={18} className="text-emerald-500" />,
    error: <AlertTriangle size={18} className="text-rose-500" />,
    info: <Info size={18} className="text-sky-500" />,
  };

  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="fixed bottom-20 right-4 z-[60] flex w-[360px] max-w-[calc(100vw-2rem)] flex-col gap-2 lg:bottom-5 lg:right-5">
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.type === 'error' ? 'alert' : 'status'}
            className="panel flex items-start gap-3 px-4 py-3 shadow-pop animate-fadeUp"
          >
            <div className="mt-0.5">{icons[t.type] || icons.info}</div>
            <p className="flex-1 text-[13px] font-medium leading-snug text-ink-700">{t.message}</p>
            <button
              className="text-ink-400 hover:text-ink-700"
              aria-label="Tutup notifikasi"
              onClick={() => hapus(t.id)}
            >
              <X size={15} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
