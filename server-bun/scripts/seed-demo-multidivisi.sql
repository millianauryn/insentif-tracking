-- Data demo multi-divisi (jalankan manual di database development, bukan production):
--   docker exec -i insetive-mariadb mariadb -uinsetive -pinsetive_2026 insetive < server-bun/scripts/seed-demo-multidivisi.sql
--
-- Isi: dua divisi tambahan yang tertaut ke cabang 1, SALES DUMMY 1 bertag
-- CONSUMER + INDUSTRIAL, SALES DUMMY 2 bertag CONSUMER + INSTITUSI.
-- Aman dijalankan ulang: divisi memakai INSERT IGNORE lewat UNIQUE name,
-- dan dokumen kloning hanya dibuat bila periode itu belum ada.

INSERT IGNORE INTO divisions (name, code, color) VALUES ('INDUSTRIAL', 'IND', '#3B6FB5'), ('INSTITUSI', 'INS', '#8E5BB0');
-- Warna tag selalu dipastikan beda, termasuk untuk baris yang sudah ada.
UPDATE divisions SET color = '#C2410C' WHERE name = 'CONSUMER';
UPDATE divisions SET color = '#3B6FB5' WHERE name = 'INDUSTRIAL';
UPDATE divisions SET color = '#8E5BB0' WHERE name = 'INSTITUSI';

SET @branch = (SELECT id FROM branches ORDER BY id LIMIT 1);
SET @consumer = (SELECT id FROM divisions WHERE name = 'CONSUMER');
SET @ind = (SELECT id FROM divisions WHERE name = 'INDUSTRIAL');
SET @ins = (SELECT id FROM divisions WHERE name = 'INSTITUSI');

INSERT IGNORE INTO branch_divisions (branch_id, division_id, is_primary)
VALUES (@branch, @consumer, 1), (@branch, @ind, 0), (@branch, @ins, 0);

-- SALES DUMMY 1: empat bulan terakhir pindah ke INDUSTRIAL.
UPDATE incentive_documents SET divisi = 'INDUSTRIAL', division_id = @ind
WHERE salesman = 'SALES DUMMY 1' AND period IN ('2026-09', '2026-10', '2026-11', '2026-12');

-- SALES DUMMY 2: kloning dokumen Desember ke INSTITUSI untuk Feb dan Mar.
SET @src = (SELECT id FROM incentive_documents
  WHERE salesman = 'SALES DUMMY 2' AND doc_kind = 'sales' ORDER BY period LIMIT 1);

INSERT INTO incentive_documents (owner_id, format_id, division_id, salesman, salesman_position_id, product, period, period_end, doc_kind, position_id, status, wilayah, insentif_total, kwitansi, divisi)
SELECT owner_id, format_id, @ins, salesman, salesman_position_id, product, '2026-02', NULL, doc_kind, position_id, status, wilayah, insentif_total, kwitansi, 'INSTITUSI'
FROM incentive_documents WHERE id = @src
  AND NOT EXISTS (SELECT 1 FROM incentive_documents WHERE salesman = 'SALES DUMMY 2' AND period = '2026-02' AND divisi = 'INSTITUSI');
SET @new1 = LAST_INSERT_ID();

INSERT INTO document_criteria_rows (document_id, criteria_id, label, target_unit, formula, target_value, achievement_value, percentage, percentage_value, status, incentive_amount, sort_order)
SELECT @new1, criteria_id, label, target_unit, formula, target_value, achievement_value, percentage, percentage_value, status, incentive_amount, sort_order
FROM document_criteria_rows WHERE document_id = @src AND @new1 > 0;

INSERT INTO golongan_rows (document_id, parent_id, label, principal_id, brand_id, target, achievement, sort_order, is_group)
SELECT @new1, NULL, label, principal_id, brand_id, target, achievement, sort_order, is_group
FROM golongan_rows WHERE document_id = @src AND @new1 > 0;

INSERT INTO incentive_documents (owner_id, format_id, division_id, salesman, salesman_position_id, product, period, period_end, doc_kind, position_id, status, wilayah, insentif_total, kwitansi, divisi)
SELECT owner_id, format_id, @ins, salesman, salesman_position_id, product, '2026-03', NULL, doc_kind, position_id, status, wilayah, insentif_total, kwitansi, 'INSTITUSI'
FROM incentive_documents WHERE id = @src
  AND NOT EXISTS (SELECT 1 FROM incentive_documents WHERE salesman = 'SALES DUMMY 2' AND period = '2026-03' AND divisi = 'INSTITUSI');
SET @new2 = LAST_INSERT_ID();

INSERT INTO document_criteria_rows (document_id, criteria_id, label, target_unit, formula, target_value, achievement_value, percentage, percentage_value, status, incentive_amount, sort_order)
SELECT @new2, criteria_id, label, target_unit, formula, target_value, achievement_value, percentage, percentage_value, status, incentive_amount, sort_order
FROM document_criteria_rows WHERE document_id = @src AND @new2 > 0;

INSERT INTO golongan_rows (document_id, parent_id, label, principal_id, brand_id, target, achievement, sort_order, is_group)
SELECT @new2, NULL, label, principal_id, brand_id, target, achievement, sort_order, is_group
FROM golongan_rows WHERE document_id = @src AND @new2 > 0;
