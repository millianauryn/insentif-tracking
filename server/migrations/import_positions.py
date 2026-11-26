#!/usr/bin/env python3
"""
Import jabatan user (BM/SPV/SALES) dari Excel ke database incentive.dev.sqlite

Logika:
- Nama employee memiliki prefix kode (contoh: "G1R2CRS BARA BUANA PUTRA")
  → strip prefix untuk mendapatkan nama bersih
- Jika nama bersih muncul sebagai SPV Name (tanpa (BM)) → SPV
- Jika nama bersih muncul sebagai SPV Name dengan (BM) → BM
- Selain itu → SALES

Hierarki:
- SPV → parent = BM yang nama bersih sama dengan spv_name
- SALES → parent = SPV yang nama bersih sama dengan spv_name

Branch mapping: company_code → branch code (normalisasi spasi)
"""

import sqlite3
import openpyxl
import re
from collections import defaultdict

EXCEL_PATH = r'C:\Users\pbj\Downloads\data sales, spv, dan cabang (1).xlsx'
DB_PATH = r'C:\software\insetive tracking\server\data\incentive.dev.sqlite'

AREA_TO_REGION = {
    'KALSEL': 'KALIMANTAN SELATAN',
    'KALTENG': 'KALIMANTAN TENGAH',
    'KALTIM': 'KALIMANTAN TIMUR',
    'KALTARA': 'KALIMANTAN UTARA',
}

# Normalisasi company code dari Excel ke code branch di database
COMPANY_CODE_TO_BRANCH = {
    'PBM2 ': 'PBM 2',
    'PBM 2': 'PBM 2',
    'PBM2': 'PBM 2',
    'BI2': 'BI 2',
    'BI 2': 'BI 2',
    'UNI HOREKA': 'HOREKA',
    'UNILEVER': 'UNILEVER',
    'LIJ KAO': 'LIJ KAO',
}


def normalize_company_code(code):
    if not code:
        return ''
    code = str(code).strip()
    return COMPANY_CODE_TO_BRANCH.get(code, code)


def normalize_code(code):
    """Hapus spasi untuk perbandingan."""
    if not code:
        return ''
    return str(code).replace(' ', '').upper()


def strip_name_prefix(name):
    """Hapus prefix kode dari nama employee.
    Contoh: 'G1R2CRS BARA BUANA PUTRA' → 'BARA BUANA PUTRA'
    Contoh: 'HELMI HENDRAWAN' → 'HELMI HENDRAWAN' (tidak ada prefix)
    """
    if not name:
        return name
    name = str(name).strip()
    # Pattern: KODE NAMA where KODE adalah 3-8 karakter alfanumerik diikuti spasi
    match = re.match(r'^[A-Z0-9]{3,8}\s+(.+)$', name, re.IGNORECASE)
    if match:
        return match.group(1).strip()
    return name


def parse_spv_name(spv_raw):
    """Parse SPV Name column. Format: 'SPV:NAME (BM)' atau 'SPV:NAME'.
    Returns (clean_name, is_bm)."""
    if not spv_raw:
        return None, False
    s = str(spv_raw).strip()
    if s.upper().startswith('SPV:'):
        s = s[4:].strip()
    is_bm = '(BM)' in s.upper()
    clean = s.replace('(BM)', '').replace('(bm)', '').strip()
    return clean, is_bm


def main():
    # Load Excel
    wb = openpyxl.load_workbook(EXCEL_PATH, read_only=True)
    ws = wb['Sheet1']

    employees = []
    for row in ws.iter_rows(min_row=3, values_only=True):
        if not row[0]:
            continue
        emp_id = str(row[0]).strip()
        company_code = normalize_company_code(row[1])
        name = str(row[2]).strip() if row[2] else ''
        spv_raw = str(row[3]).strip() if row[3] else ''
        area = str(row[4]).strip() if row[4] else ''

        if not emp_id or not name or not area:
            continue

        spv_name, spv_is_bm = parse_spv_name(spv_raw)
        clean_name = strip_name_prefix(name)

        employees.append({
            'employee_id': emp_id,
            'company_code': company_code,
            'name': name,
            'clean_name': clean_name,
            'spv_name': spv_name,
            'spv_is_bm': spv_is_bm,
            'area': area,
        })

    print(f'Total employees: {len(employees)}')

    # Kumpulkan SPV names yang dirujuk oleh employee lain
    spv_names_for_others = set()
    bm_names = set()

    for emp in employees:
        if emp['spv_name']:
            spv_names_for_others.add(emp['spv_name'])
            if emp['spv_is_bm']:
                bm_names.add(emp['spv_name'])

    print(f'Unique SPV names referenced: {len(spv_names_for_others)}')
    print(f'BM names (marked with (BM)): {len(bm_names)}')

    # Tentukan position_type
    for emp in employees:
        cn = emp['clean_name']
        if cn in bm_names:
            emp['position_type'] = 'BM'
        elif cn in spv_names_for_others:
            emp['position_type'] = 'SPV'
        else:
            emp['position_type'] = 'SALES'

    by_type = defaultdict(list)
    for emp in employees:
        by_type[emp['position_type']].append(emp)

    print(f'BM: {len(by_type.get("BM", []))}, SPV: {len(by_type.get("SPV", []))}, SALES: {len(by_type.get("SALES", []))}')

    # Connect to database
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()

    # Get region IDs
    region_ids = {}
    for area_code, region_name in AREA_TO_REGION.items():
        cursor.execute('SELECT id FROM regions WHERE name = ?', (region_name,))
        row = cursor.fetchone()
        region_ids[area_code] = row[0] if row else None

    # Get all branches: (normalized_code, area_code) -> branch_id
    cursor.execute('SELECT id, code, region_id FROM branches')
    branches = {}
    for bid, code, rid in cursor.fetchall():
        area_code = None
        for ac, rid2 in region_ids.items():
            if rid2 == rid:
                area_code = ac
                break
        if code and area_code:
            branches[(normalize_code(code), area_code)] = bid

    print(f'Total branches loaded: {len(branches)}')

    # Clear existing
    cursor.execute('DELETE FROM position_branches')
    cursor.execute('DELETE FROM positions')
    conn.commit()

    pos_id_map = {}  # (clean_name, area) -> position_id

    def get_branch_id(emp):
        cc = normalize_code(emp['company_code'])
        area_code = emp['area']
        if (cc, area_code) in branches:
            return branches[(cc, area_code)]
        return None

    # 1. Insert BM
    for emp in by_type.get('BM', []):
        branch_id = get_branch_id(emp)
        cursor.execute(
            'INSERT INTO positions (name, sales_code, position_type, parent_position_id, branch_id, active) VALUES (?, ?, ?, NULL, ?, 1)',
            (emp['name'], emp['employee_id'], 'BM', branch_id)
        )
        pos_id = cursor.lastrowid
        pos_id_map[(emp['clean_name'], emp['area'])] = pos_id
        if branch_id:
            cursor.execute(
                'INSERT INTO position_branches (position_id, branch_id) VALUES (?, ?)',
                (pos_id, branch_id)
            )

    # 2. Insert SPV (parent = BM dengan clean_name yang sama di area yang sama)
    for emp in by_type.get('SPV', []):
        branch_id = get_branch_id(emp)
        parent_id = None
        for bm_emp in by_type.get('BM', []):
            if bm_emp['clean_name'] == emp['clean_name'] and bm_emp['area'] == emp['area']:
                parent_id = pos_id_map.get((bm_emp['clean_name'], bm_emp['area']))
                break
        cursor.execute(
            'INSERT INTO positions (name, sales_code, position_type, parent_position_id, branch_id, active) VALUES (?, ?, ?, ?, ?, 1)',
            (emp['name'], emp['employee_id'], 'SPV', parent_id, branch_id)
        )
        pos_id = cursor.lastrowid
        pos_id_map[(emp['clean_name'], emp['area'])] = pos_id
        if branch_id:
            cursor.execute(
                'INSERT INTO position_branches (position_id, branch_id) VALUES (?, ?)',
                (pos_id, branch_id)
            )

    # 3. Insert SALES (parent = SPV atau BM dengan clean_name sama dengan spv_name)
    for emp in by_type.get('SALES', []):
        branch_id = get_branch_id(emp)
        parent_id = None
        target_name = emp['spv_name']
        target_area = emp['area']

        # Cari di SPV dulu
        if target_name:
            for spv_emp in by_type.get('SPV', []):
                if spv_emp['clean_name'] == target_name and spv_emp['area'] == target_area:
                    parent_id = pos_id_map.get((spv_emp['clean_name'], spv_emp['area']))
                    break

        # Jika belum ketemu, cari di BM
        if parent_id is None and target_name:
            for bm_emp in by_type.get('BM', []):
                if bm_emp['clean_name'] == target_name and bm_emp['area'] == target_area:
                    parent_id = pos_id_map.get((bm_emp['clean_name'], bm_emp['area']))
                    break

        cursor.execute(
            'INSERT INTO positions (name, sales_code, position_type, parent_position_id, branch_id, active) VALUES (?, ?, ?, ?, ?, 1)',
            (emp['name'], emp['employee_id'], 'SALES', parent_id, branch_id)
        )
        pos_id = cursor.lastrowid
        pos_id_map[(emp['clean_name'], emp['area'])] = pos_id
        if branch_id:
            cursor.execute(
                'INSERT INTO position_branches (position_id, branch_id) VALUES (?, ?)',
                (pos_id, branch_id)
            )

    conn.commit()

    # Verify
    cursor.execute('SELECT position_type, COUNT(*) FROM positions GROUP BY position_type')
    print('\n=== Positions by type ===')
    for row in cursor.fetchall():
        print(f'  {row[0]}: {row[1]}')

    cursor.execute('SELECT COUNT(*) FROM positions')
    print(f'\nTotal positions: {cursor.fetchone()[0]}')

    cursor.execute('SELECT COUNT(*) FROM position_branches')
    print(f'Total position-branch mappings: {cursor.fetchone()[0]}')

    # Show hierarchy sample
    print('\n=== Position Hierarchy Sample ===')
    cursor.execute('''
        SELECT p.name, p.position_type, p.parent_position_id, b.code, r.name
        FROM positions p
        LEFT JOIN branches b ON p.branch_id = b.id
        LEFT JOIN regions r ON b.region_id = r.id
        ORDER BY p.position_type, p.name
        LIMIT 20
    ''')
    for row in cursor.fetchall():
        parent = row[2] if row[2] else 'ROOT'
        print(f'  {row[0]} | {row[1]} | parent={parent} | {row[3]} | {row[4]}')

    # Positions per region
    print('\n=== Positions per Region ===')
    for region_name in ['KALIMANTAN SELATAN', 'KALIMANTAN TENGAH', 'KALIMANTAN TIMUR', 'KALIMANTAN UTARA']:
        region_id = region_ids.get(region_name)
        if not region_id:
            continue
        cursor.execute('''
            SELECT p.position_type, COUNT(*)
            FROM positions p
            LEFT JOIN branches b ON p.branch_id = b.id
            WHERE b.region_id = ?
            GROUP BY p.position_type
        ''', (region_id,))
        rows = cursor.fetchall()
        total = sum(r[1] for r in rows)
        print(f'  {region_name}: {total} total')
        for r in rows:
            print(f'    {r[0]}: {r[1]}')

    cursor.execute('SELECT COUNT(*) FROM positions WHERE branch_id IS NULL')
    print(f'\nPositions without branch: {cursor.fetchone()[0]}')

    conn.close()
    print('\nImport selesai!')


if __name__ == '__main__':
    main()
