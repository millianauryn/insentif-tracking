import { Component } from 'react';

// Penjaga render: error komponen anak menampilkan pesan pulih, bukan halaman kosong.
// Dibungkus per rute di App (key=pathname) sehingga pindah halaman mengaturnya ulang.
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('[ErrorBoundary]', error, info);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="flex min-h-[50vh] items-center justify-center p-6" role="alert">
        <div className="w-full max-w-md rounded-xl border border-[var(--line)] bg-white p-6 text-center shadow-sm">
          <h2 className="text-[16px] font-bold text-[var(--ink)]">Terjadi kesalahan tampilan</h2>
          <p className="mt-2 text-[12.5px] leading-relaxed text-[var(--ink-2)]">
            Halaman ini gagal dimuat. Data yang tersimpan di server tidak berubah.
            Muat ulang halaman, atau kembali ke Dashboard.
          </p>
          <div className="mt-4 flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-md bg-[#1F6B50] px-3.5 py-2 text-[12.5px] font-semibold text-white transition hover:bg-[#18563F]"
            >
              Muat Ulang
            </button>
            <a
              href="/dashboard"
              className="rounded-md border border-[var(--line)] bg-white px-3.5 py-2 text-[12.5px] font-semibold text-[var(--ink)] transition hover:bg-[var(--primary-soft)]"
            >
              Ke Dashboard
            </a>
          </div>
        </div>
      </div>
    );
  }
}
