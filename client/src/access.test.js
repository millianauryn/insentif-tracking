import { describe, it, expect } from 'vitest';
import { canOpenPage, firstOpenPage, firstDocumentPage, canManageAdmin, canCreateDocument } from './access';

describe('canOpenPage', () => {
  it('superadmin selalu boleh', () => {
    expect(canOpenPage({ role: 'superadmin' }, 'master')).toBe(true);
  });
  it('role lain ikut page_access', () => {
    const u = { role: 'observer', page_access: { dashboard: true, insetif: true, documents_sales: false } };
    expect(canOpenPage(u, 'dashboard')).toBe(true);
    expect(canOpenPage(u, 'documents_sales')).toBe(false);
  });
  it('tanpa page_access ditolak', () => {
    expect(canOpenPage({ role: 'officer' }, 'dashboard')).toBe(false);
  });
  it('tanpa user ditolak', () => {
    expect(canOpenPage(null, 'dashboard')).toBe(false);
  });
});

describe('firstOpenPage', () => {
  it('memilih halaman pertama yang diizinkan sesuai urutan', () => {
    const u = { role: 'observer', page_access: { dashboard: false, insetif: true } };
    expect(firstOpenPage(u)?.path).toBe('/analisa/grafik-omzet');
  });
  it('null bila tidak ada akses', () => {
    expect(firstOpenPage({ role: 'observer', page_access: {} })).toBe(null);
  });
});

describe('firstDocumentPage', () => {
  it('memilih halaman dokumen pertama yang diizinkan', () => {
    const u = { role: 'officer', page_access: { documents_sales: false, documents_spv: true, documents_bm: true } };
    expect(firstDocumentPage(u)?.path).toBe('/documents/spv');
  });
  it('null bila tidak ada halaman dokumen', () => {
    expect(firstDocumentPage({ role: 'observer', page_access: { dashboard: true } })).toBe(null);
  });
});

describe('canCreateDocument', () => {
  it('officer dengan halaman dokumen boleh', () => {
    expect(canCreateDocument({ role: 'officer', page_access: { documents_spv: true } })).toBe(true);
  });
  it('observer tidak boleh walau halaman dokumen terbuka', () => {
    expect(canCreateDocument({ role: 'observer', page_access: { documents_sales: true } })).toBe(false);
  });
  it('officer tanpa halaman dokumen tidak boleh', () => {
    expect(canCreateDocument({ role: 'officer', page_access: { dashboard: true } })).toBe(false);
  });
  it('superadmin selalu boleh', () => {
    expect(canCreateDocument({ role: 'superadmin' })).toBe(true);
  });
});

describe('canManageAdmin', () => {
  it('hanya superadmin', () => {
    expect(canManageAdmin({ role: 'superadmin' })).toBe(true);
    expect(canManageAdmin({ role: 'observer' })).toBe(false);
  });
});
