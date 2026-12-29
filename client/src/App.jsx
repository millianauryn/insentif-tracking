import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import { useToast } from './components/Toast';
import Layout from './components/Layout';
import Login from './pages/Login';
import { listUsers, listCriteria, listDocumentFormats, listDocuments, listMasterData, listPositions, errMsg, createDocument, updateDocument, deleteDocument, getDocument, importIncentiveExcel } from './api';
import { toApiPeriod, fromApiPeriod, currentPeriodLabel } from './lib/period';
import { canManageAdmin, firstDocumentPage, firstOpenPage } from './access';
import NoAccess from './components/NoAccess';
import ErrorBoundary from './components/ErrorBoundary';
import { useDocumentState, defaultCriteriaRows } from './hooks/useDocumentState';
import { useMasterDataState } from './hooks/useMasterDataState';
import './App.css';

const Dashboard = lazy(() => import('./pages/Dashboard'));
const Insetif = lazy(() => import('./pages/Insetif'));
const Documents = lazy(() => import('./pages/Documents'));
const SpvDocument = lazy(() => import('./pages/SpvDocument'));
const Master = lazy(() => import('./pages/Master'));
const Logs = lazy(() => import('./pages/Logs'));
const OmzetChart = lazy(() => import('./pages/OmzetChart'));

const INITIAL_SALES = {
  name: '', region: '', product: '', branch: 'Cabang Jakarta Selatan', divisi: '',
};

// Samakan label Excel dengan label aplikasi: '- ITEM / FAKTUR' = 'ITEM / FAKTOR'.
const normalizeCriteriaLabel = (label) => String(label || '')
  .toUpperCase()
  .replace(/^[-\s]+/, '')
  .replace(/\bFAKTUR\b/g, 'FAKTOR')
  .replace(/\s+/g, ' ')
  .trim();

// Baris default: satu brand, TOTAL DIVISI, dan TOTAL sudah ada di bawah.
const defaultGolonganRows = () => [
  { id: 'r-default-1', label: '', target: 100, achievement: '', type: 'brand', isGroup: false },
  { id: 'r-default-2', label: 'TOTAL DIVISI', target: '', achievement: '', type: 'total-divisi', isGroup: true, divisi: '' },
  { id: 'r-default-3', label: 'TOTAL', target: '', achievement: '', type: 'total', isGroup: true },
];

// Redirect ke URL baru sambil membawa query string (bookmark/refresh tetap benar).
function RedirectWithQuery({ to }) {
  const location = useLocation();
  return <Navigate to={`${to}${location.search}`} replace />;
}

function App() {
  const { user, loading: authLoading, logout } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  // --- Document state from hook ---
  const {
    golonganRows, setGolonganRows,
    criteriaRows, setCriteriaRows,
    criteria, setCriteria,
    sales, setSales,
    documentId, setDocumentId,
    documentFormatId, setDocumentFormatId,
    documents, setDocuments,
    spvTargetId, setSpvTargetId,
    period, setPeriod,
    documentStatus, setDocumentStatus,
    saved, setSaved,
    saving, setSaving,
    insentifTotal, setInsentifTotal,
    kwitansi, setKwitansi,
    updateSales, updateGolonganRow, removeGolonganRow, addGolonganRow, reorderGolonganRow,
    buildGolonganRows, buildCriteriaRows,
    computeInsentifTotal,
    makeRow,
  } = useDocumentState();

  // Daftar dokumen dimuat sekali saat masuk; halaman Analisa memakainya.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    listDocuments()
      .then(({ documents: next }) => { if (!cancelled && next) setDocuments(next); })
      .catch((err) => { if (!cancelled) toast('error', errMsg(err)); });
    return () => { cancelled = true; };
  }, [user, setDocuments, toast]);

  // --- Master data state from hook ---
  const {
    adminData, setAdminData,
    positions, setPositions,
    reloadMasterData,
  } = useMasterDataState(user, toast, listUsers, listCriteria, listMasterData, listPositions);

  // --- CRUD functions using hook state + API ---
  const saveDraft = useCallback(async () => {
    if (saving) return;
    if (!documentFormatId) {
      toast('error', 'Format dokumen belum tersedia.');
      return;
    }
    setSaving(true);
    try {
      const result = await createDocument({
        format_id: documentFormatId,
        salesman: sales.name,
        product: sales.product || '',
        period: toApiPeriod(period),
        wilayah: sales.region || null,
        divisi: sales.divisi || null,
        insentif_total: insentifTotal,
        golongan_rows: buildGolonganRows(),
        criteria_rows: buildCriteriaRows(),
        kwitansi,
      });
      setDocumentId(result.document.id);
      setDocumentStatus(result.document.status);
      setDocuments((current) => [result.document, ...current.filter((d) => d.id !== result.document.id)]);
      setSaved(true);
      toast('success', 'Dokumen tersimpan.');
    } catch (err) {
      toast('error', errMsg(err));
    } finally {
      setSaving(false);
    }
  }, [saving, documentFormatId, sales, period, insentifTotal, buildGolonganRows, buildCriteriaRows, kwitansi, toast, errMsg]);

  const updateDraft = useCallback(async () => {
    if (saving) return;
    if (!documentId) return;
    setSaving(true);
    try {
      const result = await updateDocument(documentId, {
        salesman: sales.name,
        product: sales.product || '',
        period: toApiPeriod(period),
        wilayah: sales.region || null,
        divisi: sales.divisi || null,
        insentif_total: insentifTotal,
        golongan_rows: buildGolonganRows(),
        criteria_rows: buildCriteriaRows(),
        kwitansi,
      });
      setDocumentStatus(result.document.status);
      setDocuments((current) => current.map((d) => d.id === result.document.id ? result.document : d));
      setSaved(true);
      toast('success', 'Dokumen terupdate.');
    } catch (err) {
      toast('error', errMsg(err));
    } finally {
      setSaving(false);
    }
  }, [saving, documentId, sales, period, insentifTotal, buildGolonganRows, buildCriteriaRows, kwitansi, toast, errMsg]);

  const updateCriteriaRow = useCallback((criteriaId, field, value) =>
    setCriteriaRows((current) =>
      current.map((row) =>
        row.criteria_id !== criteriaId ? row : { ...row, [field]: value }
      )
    ), []);
  const removeDocument = useCallback(async (id) => {
    try {
      await deleteDocument(id);
      setDocuments((current) => current.filter((d) => String(d.id) !== String(id)));
      if (String(documentId) === String(id)) cancelEdit();
      toast('success', 'Dokumen dihapus.');
    } catch (err) {
      toast('error', errMsg(err));
    }
  }, [documentId, deleteDocument, toast, errMsg]);

  const loadDocument = useCallback(async (doc) => {
    if (doc.doc_kind === 'spv') { setSpvTargetId(doc.id); navigate('/documents/spv'); return; }
    navigate('/documents');
    try {
      const { document: full } = await getDocument(doc.id);
      setDocumentId(full.id);
      setDocumentStatus(full.status);
      setDocumentFormatId(full.format_id);
      setGolonganRows(
        full.golongan_rows?.length
          ? full.golongan_rows.map((row) => {
              let type = 'brand';
              let divisi = '';
              if (row.is_group) {
                const label = (row.label || '').toUpperCase();
                if (label.startsWith('TOTALDIVISI:')) { type = 'total-divisi'; divisi = (row.label || '').slice(12); }
                else if (label.startsWith('DIVISI:')) { type = 'divisi'; divisi = (row.label || '').slice(7); }
                else if (label.includes('TOTAL DIVISI')) type = 'total-divisi';
                else if (label === 'TOTAL') type = 'total';
                else type = 'principal';
              }
              return makeRow({
                label: row.label || '',
                divisi,
                isGroup: !!row.is_group,
                type,
                target: row.target != null ? 100 : '',
                achievement: row.achievement != null ? row.achievement : '',
              });
            })
          : defaultGolonganRows()
      );
      setCriteriaRows(
        full.criteria_rows?.length
          ? full.criteria_rows.map((row) => ({
              criteria_id: row.criteria_id,
              label: row.label,
              target_value: row.label === 'TOTAL OMZET' ? '100' : (row.target_value ?? ''),
              achievement_value: row.label === 'TOTAL OMZET' ? (row.achievement_value ?? '') : (row.achievement_value ?? ''),
              percentage_value: row.percentage_value ?? '',
              incentive_amount: row.incentive_amount ?? '',
            }))
          : criteria.length ? criteria.map((c) => ({ criteria_id: c.id, label: c.label, target_value: c.label === 'TOTAL OMZET' ? '100' : '', achievement_value: '', percentage_value: '', incentive_amount: '' })) : defaultCriteriaRows()
      );
      setSales({ ...INITIAL_SALES, name: full.salesman || '', product: full.product || '', region: full.wilayah || '', divisi: full.divisi || '' });
      setPeriod(fromApiPeriod(full.period));
      setInsentifTotal(full.insentif_total ?? null);
      setKwitansi({
        penerima: full.kwitansi?.penerima || 'PT. BINTANG SINAR JAYA',
        jumlahUang: full.kwitansi?.jumlahUang || '',
        keterangan: full.kwitansi?.keterangan || '',
        terbilang: full.kwitansi?.terbilang || '',
        nominal: full.kwitansi?.nominal || '',
      });
      setSaved(true);
    } catch (err) {
      toast('error', errMsg(err));
    }
  }, [toast, errMsg, getDocument, navigate, setSpvTargetId, setDocumentId, setDocumentStatus, setDocumentFormatId, setGolonganRows, setCriteriaRows, setSales, setPeriod, setInsentifTotal, setKwitansi, criteria, defaultGolonganRows, makeRow]);

  // Isi form sales dari file Excel insentif (header, golongan, kriteria).
  const applyParsedExcel = useCallback((parsed) => {
    setSales((prev) => ({
      ...prev,
      name: parsed.salesman || prev.name,
      region: parsed.wilayah || prev.region,
      product: parsed.product || prev.product,
    }));
    if (parsed.period) setPeriod(parsed.period);
    if (Array.isArray(parsed.golongan_rows) && parsed.golongan_rows.length) {
      // Hanya baris yang punya nilai sendiri yang dipakai. Tercapai selalu
      // memakai kolom %, bukan angka Rp. Baris divisi harus ada di master.
      const divisionNames = new Set((adminData?.masterData?.divisions || []).map((d) => String(d.name).toLowerCase()));
      const kept = [];
      for (const r of parsed.golongan_rows) {
        // Urutan tetap seperti file; hanya baris tanpa nilai yang dibuang.
        if (r.type === 'brand') {
          if (r.percentage == null || r.percentage <= 0) continue;
        } else if (r.type === 'divisi') {
          if (!r.divisi || !divisionNames.has(String(r.divisi).toLowerCase())) continue;
        } else if (r.type === 'principal') {
          // Principal tanpa nilai % positif dibuang, sama seperti brand.
          if (r.percentage == null || r.percentage <= 0) continue;
        } else if (r.type === 'total' || r.type === 'total-divisi') {
          if (!Number(r.target) && !Number(r.achievement)) continue;
        }
        kept.push(r);
      }
      setGolonganRows(kept.map((r) => makeRow({
        label: r.label || '',
        divisi: r.divisi || '',
        isGroup: !!r.is_group,
        type: r.type,
        // Nominal Rp dari file; kolom % dipakai untuk memutuskan baris mana
        // yang bernilai, bukan sebagai nilai tercapai.
        target: r.target ?? '',
        achievement: r.achievement ?? '',
      })));
    }
    if (Array.isArray(parsed.criteria_rows) && parsed.criteria_rows.length) {
      setCriteriaRows((rows) => rows.map((row) => {
        const hit = parsed.criteria_rows.find(
          (c) => normalizeCriteriaLabel(c.label) === normalizeCriteriaLabel(row.label),
        );
        if (!hit) return row;
        return {
          ...row,
          target_value: hit.target_value ?? '',
          achievement_value: hit.achievement_value ?? '',
          percentage_value: hit.percentage_value ?? '',
          incentive_amount: hit.incentive_amount ?? '',
        };
      }));
    }
    if (parsed.insentif_total != null) setInsentifTotal(parsed.insentif_total);
  }, [setSales, setPeriod, setGolonganRows, setCriteriaRows, setInsentifTotal, makeRow]);

  // Import batch Excel multi-sheet: server menyimpan tiap sheet sales terpilih.
  const importExcelBatch = useCallback(async (file, sheetNames, overwrite = []) => {
    // Format dokumen bisa belum dipilih di form kosong: pakai format aktif pertama.
    let formatId = documentFormatId;
    if (!formatId) {
      const { formats } = await listDocumentFormats();
      formatId = (formats || []).find((f) => f.name === 'Sales')?.id || formats?.[0]?.id;
    }
    if (!formatId) {
      toast('error', 'Format dokumen belum tersedia.');
      return { report: [] };
    }
    const res = await importIncentiveExcel(file, sheetNames, formatId, overwrite);
    const report = res.report || [];
    const ok = report.filter((r) => r.action === 'created' || r.action === 'overwritten').length;
    const failed = report.filter((r) => r.action === 'failed');
    const { documents: next } = await listDocuments();
    setDocuments(next);
    if (ok) toast('success', `${ok} dokumen berhasil diimport.`);
    if (failed.length) toast('error', `${failed.length} sheet gagal, mis. ${failed[0].sheet}: ${failed[0].error}`);
    return res;
  }, [documentFormatId, toast]);

  const cancelEdit = useCallback(() => {
    setDocumentId(null);
    setDocumentStatus('');
    setGolonganRows(defaultGolonganRows());
    setCriteriaRows(criteria.length ? criteria.map((c) => ({ criteria_id: c.id, label: c.label, target_value: c.label === 'TOTAL OMZET' ? '100' : '', achievement_value: '', percentage_value: '', incentive_amount: '' })) : defaultCriteriaRows());
    setSales(INITIAL_SALES);
    setPeriod(currentPeriodLabel());
    setInsentifTotal(null);
    setKwitansi({ penerima: 'PT. BINTANG SINAR JAYA', jumlahUang: '', keterangan: '', terbilang: '', nominal: '' });
    setSaved(false);
  }, [criteria, setGolonganRows, setCriteriaRows, setSales, setPeriod, setInsentifTotal, setKwitansi, defaultGolonganRows]);

  // --- Render document type components ---
  const renderDocuments = (type) => (type === 'sales'
    ? <Suspense fallback={<div role="status">Memuat…</div>}>
        <Documents
          docType="sales"
          user={user}
          documents={documents}
          onRefresh={listDocuments}
          setDocuments={setDocuments}
          onCreate={saveDraft}
          onUpdate={updateDraft}
          onImportExcel={applyParsedExcel}
          onImportSheets={importExcelBatch}
          onLoad={loadDocument}
          onCancel={cancelEdit}
          onDelete={removeDocument}
          documentId={documentId}
          golonganRows={golonganRows}
          updateGolonganRow={updateGolonganRow}
          removeGolonganRow={removeGolonganRow}
          addGolonganRow={addGolonganRow}
          reorderGolonganRow={reorderGolonganRow}
          criteria={criteria}
          criteriaRows={criteriaRows}
          updateCriteriaRow={updateCriteriaRow}
          updateSales={updateSales}
          sales={sales}
          period={period}
          setPeriod={setPeriod}
          kwitansi={kwitansi}
          setKwitansi={setKwitansi}
          insentifTotal={insentifTotal}
          setInsentifTotal={setInsentifTotal}
          documentStatus={documentStatus}
          saved={saved}
          salesDivisi={sales.divisi}
          setSalesDivisi={(v) => updateSales('divisi', v)}
          masterData={{ divisions: adminData?.masterData?.divisions, principals: adminData?.masterData?.principals, brands: adminData?.masterData?.brands, regions: adminData?.masterData?.regions, branches: adminData?.masterData?.branches }}
          positions={positions}
        />
      </Suspense>
    : type === 'bm'
    ? <Suspense fallback={<div role="status">Memuat…</div>}>
        <Documents
          docType="bm"
          user={user}
          documents={documents}
          onRefresh={listDocuments}
          setDocuments={setDocuments}
          onCreate={saveDraft}
          onUpdate={updateDraft}
          onLoad={loadDocument}
          onCancel={cancelEdit}
          onDelete={removeDocument}
            documentId={documentId}
            golonganRows={golonganRows}
            updateGolonganRow={updateGolonganRow}
            removeGolonganRow={removeGolonganRow}
            addGolonganRow={addGolonganRow}
            reorderGolonganRow={reorderGolonganRow}
            criteria={criteria}
            criteriaRows={criteriaRows}
            updateCriteriaRow={updateCriteriaRow}
            updateSales={updateSales}
            sales={sales}
            period={period}
            setPeriod={setPeriod}
            kwitansi={kwitansi}
            setKwitansi={setKwitansi}
            insentifTotal={insentifTotal}
            setInsentifTotal={setInsentifTotal}
            documentStatus={documentStatus}
            saved={saved}
            salesDivisi={sales.divisi}
            setSalesDivisi={(v) => updateSales('divisi', v)}
            masterData={{ divisions: adminData?.masterData?.divisions, principals: adminData?.masterData?.principals, brands: adminData?.masterData?.brands, regions: adminData?.masterData?.regions, branches: adminData?.masterData?.branches }}
            positions={positions}
          />
        </Suspense>
    : null);

  if (authLoading) return <div role="status">Memuat sesi...</div>;

  return (
    <ErrorBoundary key={location.pathname}>
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/" element={<Navigate to="/dashboard" replace />} />
      <Route
        path="/dashboard"
        element={user ? (
          <Layout breadcrumb={['Dashboard']}>
            <Suspense fallback={<div role="status">Memuat…</div>}>
              <Dashboard
                documents={documents}
                user={user}
                positions={positions}
                masterData={adminData?.masterData}
                period={period}
                onNewDoc={() => { setDocumentId(null); navigate('/documents'); }}
              />
            </Suspense>
          </Layout>
        ) : <Navigate to="/login" replace={true} />}
      />
      {/* URL lama tetap hidup: redirect sambil membawa query string. */}
      <Route path="/insetif" element={<RedirectWithQuery to="/analisa/dokumen-tersimpan" />} />
      <Route path="/grafik" element={<RedirectWithQuery to="/analisa/grafik-omzet" />} />
      <Route path="/analisa/dokumen-tersimpan" element={user ? (
        <Layout title={null} breadcrumb={['Dokumen Tersimpan']}>
          <Suspense fallback={<div role="status">Memuat…</div>}>
            <Insetif
              documents={documents}
              setDocuments={setDocuments}
              positions={positions}
              masterData={adminData?.masterData}
              onLoad={(doc) => { setDocumentId(doc.id); navigate('/documents'); }}
              onDelete={removeDocument}
              onNewDoc={() => { setDocumentId(null); navigate('/documents'); }}
            />
          </Suspense>
        </Layout>
      ) : <Navigate to="/login" replace={true} />}
      />
      <Route path="/analisa/grafik-omzet" element={user ? (
        <Layout title="Grafik Omzet" breadcrumb={['Grafik Omzet']}>
          <Suspense fallback={<div role="status">Memuat…</div>}>
            <OmzetChart positions={positions} masterData={adminData?.masterData} />
          </Suspense>
        </Layout>
      ) : <Navigate to="/login" replace={true} />}
      />
      <Route path="/documents" element={user ? (
        <Navigate to={firstDocumentPage(user)?.path || firstOpenPage(user)?.path || '/no-access'} replace />
      ) : <Navigate to="/login" replace={true} />} />
      <Route
        path="/documents/sales"
        element={user ? (
          <Layout breadcrumb={['Dokumen', 'Sales']}>
            <Suspense fallback={<div role="status">Memuat…</div>}>
              {renderDocuments('sales')}
            </Suspense>
          </Layout>
        ) : <Navigate to="/login" replace={true} />}
      />
      <Route path="/documents/bm" element={user ? (
        <Layout breadcrumb={['Dokumen', 'BM']}>
          <Suspense fallback={<div role="status">Memuat…</div>}>
            {renderDocuments('bm')}
          </Suspense>
        </Layout>
      ) : <Navigate to="/login" replace={true} />}
      />
      <Route path="/documents/spv" element={user ? (
        <Layout breadcrumb={['Dokumen', 'SPV']}>
          <Suspense fallback={<div role="status">Memuat…</div>}>
            <SpvDocument
              user={user}
              positions={positions}
              masterData={adminData?.masterData}
              setDocuments={setDocuments}
              documentFormatId={documentFormatId}
              loadTargetId={spvTargetId}
              onLoadDone={() => setSpvTargetId(null)}
            />
          </Suspense>
        </Layout>
      ) : <Navigate to="/login" replace={true} />}
      />
      <Route
        path="/master"
        element={user && canManageAdmin(user) ? (
          <Layout title="Data Master" breadcrumb={['Data Master']}>
            <Suspense fallback={<div role="status">Memuat…</div>}>
              <Master data={adminData} onRefresh={reloadMasterData} user={user} />
            </Suspense>
          </Layout>
        ) : user ? (
          <Navigate to={firstOpenPage(user)?.path || '/no-access'} replace={true} />
        ) : <Navigate to="/login" replace={true} />}
      />
      <Route
        path="/logs"
        element={user && canManageAdmin(user) ? (
          <Layout title="Log" breadcrumb={['Log']}>
            <Suspense fallback={<div role="status">Memuat…</div>}>
              <Logs />
            </Suspense>
          </Layout>
        ) : user ? (
          <Navigate to={firstOpenPage(user)?.path || '/no-access'} replace={true} />
        ) : <Navigate to="/login" replace={true} />}
      />
      <Route
        path="/no-access"
        element={user ? (
          <NoAccess onLogout={async () => { await logout(); navigate('/login'); }} />
        ) : <Navigate to="/login" replace={true} />}
      />
    </Routes>
    </ErrorBoundary>
  );
}

export { listUsers, listCriteria, listDocumentFormats, listDocuments, listMasterData, listPositions, errMsg, canManageAdmin };
export default App;