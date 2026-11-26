import { useCallback, useState } from 'react';
import { computeTotalFor, computeGrandTotal } from '../lib/golongan';
import { parseMoney } from '../lib/money';
import { currentPeriodLabel } from '../lib/period';

export function useDocumentState() {
  // Golongan rows state
  const [golonganRows, setGolonganRows] = useState(() => [
    { label: '', target: 100, achievement: '', type: 'brand', isGroup: false },
    { label: 'TOTAL DIVISI', target: '', achievement: '', type: 'total-divisi', isGroup: true, divisi: '' },
    { label: 'TOTAL', target: '', achievement: '', type: 'total', isGroup: true },
  ]);

  const [criteriaRows, setCriteriaRows] = useState([]);
  const [criteria, setCriteria] = useState([]);
  const [sales, setSales] = useState({ name: '', region: '', product: '', branch: 'Cabang Jakarta Selatan', divisi: '' });
  const [documentId, setDocumentId] = useState(null);
  const [documentFormatId, setDocumentFormatId] = useState(null);
  const [documents, setDocuments] = useState([]);
  const [spvTargetId, setSpvTargetId] = useState(null);
  const [documentStatus, setDocumentStatus] = useState('');
  const [period, setPeriod] = useState(currentPeriodLabel());
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [insentifTotal, setInsentifTotal] = useState(null);
  const [kwitansi, setKwitansi] = useState({ penerima: 'PT. BINTANG SINAR JAYA', jumlahUang: '', keterangan: '', terbilang: '', nominal: '' });

  // Row ID helper (stable across re-renders via ref)
  const nextRowIdRef = { current: 1 };
  const makeRow = (props = {}) => ({ id: `r${nextRowIdRef.current++}`, ...props });

  // Actions (pure state setters)
  const updateSales = useCallback((field, value) => setSales((c) => ({ ...c, [field]: value })), []);
  const updateGolonganRow = useCallback((id, field, value) =>
    setGolonganRows((current) => {
      const row = current.find((r) => r.id === id);
      const next = row
        ? current.map((r) => r.id !== id ? r : { ...row, [field]: value })
          : current;
      if (field === 'achievement' && row?.type === 'principal') next.target = value === '' || value == null ? '' : 100;
      return [...next];
    }), []);
  const removeGolonganRow = useCallback((id) =>
    setGolonganRows((current) => {
      const next = current.filter((row) => row.id !== id);
      return next.length ? next : [
        { label: '', target: 100, achievement: '', type: 'brand', isGroup: false },
        { label: 'TOTAL DIVISI', target: '', achievement: '', type: 'total-divisi', isGroup: true, divisi: '' },
        { label: 'TOTAL', target: '', achievement: '', type: 'total', isGroup: true },
      ];
    }), []);
  const addGolonganRow = useCallback((type = 'brand') => {
    const isGroup = type === 'principal' || type === 'total-divisi' || type === 'total' || type === 'divisi';
    const label = type === 'total-divisi' ? 'TOTAL DIVISI' : type === 'total' ? 'TOTAL' : '';
    const row = makeRow({ label, isGroup, type, divisi: '', target: type === 'brand' ? 100 : '', achievement: '' });
    setGolonganRows((current) => {
      let insertAt = current.length;
      while (insertAt > 0 && (current[insertAt - 1].type === 'total-divisi' || current[insertAt - 1].type === 'total')) insertAt -= 1;
      return [...current.slice(0, insertAt), row, ...current.slice(insertAt)];
    });
    setSaved(false);
  }, []);
  const reorderGolonganRow = useCallback((fromIndex, toIndex) => {
    setGolonganRows((current) => {
      const arr = [...current]; arr.splice(toIndex, 0, arr.splice(fromIndex, 1)[0]);
      return arr;
    });
    setSaved(false);
  }, []);

  // Derived: compute insentif total from golongan rows
  const computeInsentifTotal = useCallback(() => {
    const totalIndex = golonganRows.map((r) => r.type).lastIndexOf('total');
    const total = totalIndex >= 0 ? computeTotalFor(golonganRows, totalIndex) : computeGrandTotal(golonganRows);
    return total.target > 0 ? Math.round((total.achievement / total.target) * 1000) / 10 : 0;
  }, [golonganRows]);

  // Build golongan rows payload for API
  const buildGolonganRows = useCallback(() => buildGolonganRowsPayload(golonganRows, null), [golonganRows]);

  // Build criteria rows payload
  const buildCriteriaRows = useCallback(() =>
    criteriaRows
      .filter((row) => row.target_value != null || row.achievement_value != null || row.incentive_amount != null || row.percentage_value != null)
      .map((row) => ({
        criteria_id: row.criteria_id,
        target_value: row.target_value != null ? parseMoney(row.target_value) : null,
        achievement_value: row.achievement_value != null ? parseMoney(row.achievement_value) : null,
        percentage_value: row.percentage_value != null ? parseMoney(row.percentage_value) : null,
        incentive_amount: row.incentive_amount != null ? parseMoney(row.incentive_amount) : null,
      }))
  , [criteriaRows]);

  return {
    // ALL state — pages get these as props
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

    // Actions — pages call these; they close over hook state + API functions
    updateSales, updateGolonganRow, removeGolonganRow, addGolonganRow, reorderGolonganRow,
    buildGolonganRows, buildCriteriaRows,
    computeInsentifTotal,
    makeRow,
  };
}