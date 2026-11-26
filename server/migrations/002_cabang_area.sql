-- Migration: Add cabang (branch) data from Excel "data sales, spv, dan cabang (1).xlsx"
-- Maps company codes to cabang per area (wilayah)
-- Region codes: KALSEL, KALTENG, KALTIM, KALTARA

PRAGMA foreign_keys = ON;

-- Ensure regions exist (insert if missing)
INSERT OR IGNORE INTO regions (name, is_active) VALUES
    ('KALIMANTAN SELATAN', 1),
    ('KALIMANTAN TENGAH', 1),
    ('KALIMANTAN TIMUR', 1),
    ('KALIMANTAN UTARA', 1);

-- Get region IDs for reference (we'll use subqueries in inserts below)

-- ============================================
-- KALSEL branches (Kalimantan Selatan)
-- ============================================
INSERT OR IGNORE INTO branches (name, code, city, region_id)
SELECT 'PT. PULAU BARU JAYA', 'PBJ', 'BANJARMASIN', r.id FROM regions r WHERE r.name = 'KALIMANTAN SELATAN';

INSERT OR IGNORE INTO branches (name, code, city, region_id)
SELECT 'PT. PULAU BARU JAYA 2', 'PBJ 2', 'BANJARMASIN', r.id FROM regions r WHERE r.name = 'KALIMANTAN SELATAN';

INSERT OR IGNORE INTO branches (name, code, city, region_id)
SELECT 'PT. PULAU BARU JAYA 3', 'PBJ 3', 'BANJARMASIN', r.id FROM regions r WHERE r.name = 'KALIMANTAN SELATAN';

INSERT OR IGNORE INTO branches (name, code, city, region_id)
SELECT 'CV. PUTRA NIAGA MAKMUR', 'NSJ', 'TANJUNG', r.id FROM regions r WHERE r.name = 'KALIMANTAN SELATAN';

INSERT OR IGNORE INTO branches (name, code, city, region_id)
SELECT 'UNI HOREKA', 'HOREKA', 'BANJARMASIN', r.id FROM regions r WHERE r.name = 'KALIMANTAN SELATAN';

INSERT OR IGNORE INTO branches (name, code, city, region_id)
SELECT '', 'LIB', 'BARABAI', r.id FROM regions r WHERE r.name = 'KALIMANTAN SELATAN';

INSERT OR IGNORE INTO branches (name, code, city, region_id)
SELECT '', 'LIB 2', 'BARABAI', r.id FROM regions r WHERE r.name = 'KALIMANTAN SELATAN';

INSERT OR IGNORE INTO branches (name, code, city, region_id)
SELECT '', 'LIJ', 'BANJARMASIN', r.id FROM regions r WHERE r.name = 'KALIMANTAN SELATAN';

INSERT OR IGNORE INTO branches (name, code, city, region_id)
SELECT '', 'LIJ KAO', '', r.id FROM regions r WHERE r.name = 'KALIMANTAN SELATAN';

INSERT OR IGNORE INTO branches (name, code, city, region_id)
SELECT '', 'PIJ', 'BANJARMASIN', r.id FROM regions r WHERE r.name = 'KALIMANTAN SELATAN';

INSERT OR IGNORE INTO branches (name, code, city, region_id)
SELECT '', 'PIJ 2', 'BANJARMASIN', r.id FROM regions r WHERE r.name = 'KALIMANTAN SELATAN';

INSERT OR IGNORE INTO branches (name, code, city, region_id)
SELECT '', 'UJI', 'BANJARBARU', r.id FROM regions r WHERE r.name = 'KALIMANTAN SELATAN';

INSERT OR IGNORE INTO branches (name, code, city, region_id)
SELECT '', 'UJI 2', 'BANJARBARU', r.id FROM regions r WHERE r.name = 'KALIMANTAN SELATAN';

INSERT OR IGNORE INTO branches (name, code, city, region_id)
SELECT 'BSJ', 'BSJ', 'BATULICIN', r.id FROM regions r WHERE r.name = 'KALIMANTAN SELATAN';

INSERT OR IGNORE INTO branches (name, code, city, region_id)
SELECT 'BSJ 2', 'BSJ 2', 'KOTABARU', r.id FROM regions r WHERE r.name = 'KALIMANTAN SELATAN';

INSERT OR IGNORE INTO branches (name, code, city, region_id)
SELECT 'UNILEVER', 'UNILEVER', 'BANJARMASIN', r.id FROM regions r WHERE r.name = 'KALIMANTAN SELATAN';

-- ============================================
-- KALTENG branches (Kalimantan Tengah)
-- ============================================
INSERT OR IGNORE INTO branches (name, code, city, region_id)
SELECT '', 'CNS', 'KAPUAS', r.id FROM regions r WHERE r.name = 'KALIMANTAN TENGAH';

INSERT OR IGNORE INTO branches (name, code, city, region_id)
SELECT '', 'KNU', 'PALANGKARAYA', r.id FROM regions r WHERE r.name = 'KALIMANTAN TENGAH';

INSERT OR IGNORE INTO branches (name, code, city, region_id)
SELECT '', 'KNU 2', 'PALANGKARAYA', r.id FROM regions r WHERE r.name = 'KALIMANTAN TENGAH';

INSERT OR IGNORE INTO branches (name, code, city, region_id)
SELECT '', 'KNU 3', 'PALANGKARAYA', r.id FROM regions r WHERE r.name = 'KALIMANTAN TENGAH';

INSERT OR IGNORE INTO branches (name, code, city, region_id)
SELECT '', 'PNB', 'SAMPIT', r.id FROM regions r WHERE r.name = 'KALIMANTAN TENGAH';

INSERT OR IGNORE INTO branches (name, code, city, region_id)
SELECT '', 'PNS', 'PANGKALANBUN', r.id FROM regions r WHERE r.name = 'KALIMANTAN TENGAH';

INSERT OR IGNORE INTO branches (name, code, city, region_id)
SELECT '', 'SNB', 'MUARA TEWEH', r.id FROM regions r WHERE r.name = 'KALIMANTAN TENGAH';

-- ============================================
-- KALTIM branches (Kalimantan Timur)
-- ============================================
INSERT OR IGNORE INTO branches (name, code, city, region_id)
SELECT '', 'BI', 'BALIKPAPAN', r.id FROM regions r WHERE r.name = 'KALIMANTAN TIMUR';

INSERT OR IGNORE INTO branches (name, code, city, region_id)
SELECT '', 'BI 2', 'GROGOT', r.id FROM regions r WHERE r.name = 'KALIMANTAN TIMUR';

INSERT OR IGNORE INTO branches (name, code, city, region_id)
SELECT '', 'PBB', 'BERAU', r.id FROM regions r WHERE r.name = 'KALIMANTAN TIMUR';

INSERT OR IGNORE INTO branches (name, code, city, region_id)
SELECT '', 'PBI', 'SAMARINDA', r.id FROM regions r WHERE r.name = 'KALIMANTAN TIMUR';

INSERT OR IGNORE INTO branches (name, code, city, region_id)
SELECT '', 'PBM', 'SAMARINDA', r.id FROM regions r WHERE r.name = 'KALIMANTAN TIMUR';

INSERT OR IGNORE INTO branches (name, code, city, region_id)
SELECT '', 'PBM 2', 'SAMARINDA', r.id FROM regions r WHERE r.name = 'KALIMANTAN TIMUR';

INSERT OR IGNORE INTO branches (name, code, city, region_id)
SELECT '', 'PBM 3', 'BONTANG', r.id FROM regions r WHERE r.name = 'KALIMANTAN TIMUR';

INSERT OR IGNORE INTO branches (name, code, city, region_id)
SELECT '', 'PBM 4', 'SANGATTA', r.id FROM regions r WHERE r.name = 'KALIMANTAN TIMUR';

-- ============================================
-- KALTARA branches (Kalimantan Utara)
-- ============================================
INSERT OR IGNORE INTO branches (name, code, city, region_id)
SELECT '', 'PBS', 'TARAKAN', r.id FROM regions r WHERE r.name = 'KALIMANTAN UTARA';

INSERT OR IGNORE INTO branches (name, code, city, region_id)
SELECT '', 'PBS 2', 'T. SELOR', r.id FROM regions r WHERE r.name = 'KALIMANTAN UTARA';

INSERT OR IGNORE INTO branches (name, code, city, region_id)
SELECT '', 'PBB', 'BERAU', r.id FROM regions r WHERE r.name = 'KALIMANTAN UTARA';

-- Create branch_regions mappings (branch_id, region_id)
-- These ensure each branch is linked to its region via the junction table
-- (branches table already has region_id, but branch_regions provides many-to-many flexibility)

-- Insert branch_regions for all branches that have region_id set
INSERT OR IGNORE INTO branch_regions (branch_id, region_id)
SELECT b.id, b.region_id FROM branches b WHERE b.region_id IS NOT NULL;

-- ============================================
-- Update positions to map to correct branches
-- Based on company code mapping from Excel:
-- We need to match positions' sales_code prefix or name pattern to cabang codes
-- This is a best-effort mapping; positions without a clear cabang stay as-is

-- Example mapping logic (to be refined based on actual data):
-- Positions with sales_code starting with certain prefixes map to specific cabang
-- For now, we leave existing position->branch assignments as they are,
-- since the positions table (23 rows) is sample/test data.
-- The full 512 employee data comes from AGLiS sync or Excel import.

-- Summary of what this migration does:
-- 1. Adds 30 new branches (total 34 with existing 4)
-- 2. Maps each branch to its region (KALSEL/KALTENG/KALTIM/KALTARA)
-- 3. Creates branch_regions junction entries
-- 4. Existing positions keep their current branch assignments
