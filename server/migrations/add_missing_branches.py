#!/usr/bin/env python3
"""
Add missing branches to incentive.dev.sqlite.
These branches exist in Excel but were skipped due to UNIQUE name constraint.
"""

import sqlite3

DB_PATH = r'C:\software\insetive tracking\server\data\incentive.dev.sqlite'

AREA_TO_REGION = {
    'KALSEL': 'KALIMANTAN SELATAN',
    'KALTENG': 'KALIMANTAN TENGAH',
    'KALTIM': 'KALIMANTAN TIMUR',
    'KALTARA': 'KALIMANTAN UTARA',
}

# Missing branches: (name, code, city, region_key)
MISSING_BRANCHES = [
    # KALSEL
    ('PT. PULAU BARU JAYA 2', 'PBJ 2', 'BANJARMASIN', 'KALSEL'),
    ('PT. PULAU BARU JAYA 3', 'PBJ 3', 'BANJARMASIN', 'KALSEL'),
    ('Cabang LIJ', 'LIJ', 'BANJARMASIN', 'KALSEL'),
    ('Cabang LIJ KAO', 'LIJ KAO', '', 'KALSEL'),
    ('Cabang PIJ', 'PIJ', 'BANJARMASIN', 'KALSEL'),
    ('Cabang PIJ 2', 'PIJ 2', 'BANJARMASIN', 'KALSEL'),
    ('Cabang UJI', 'UJI', 'BANJARBARU', 'KALSEL'),
    ('Cabang UJI 2', 'UJI 2', 'BANJARBARU', 'KALSEL'),
    ('UNILEVER', 'UNILEVER', 'BANJARMASIN', 'KALSEL'),
    ('BSJ', 'BSJ', 'BATULICIN', 'KALSEL'),
    ('BSJ 2', 'BSJ 2', 'KOTABARU', 'KALSEL'),
    # KALTENG
    ('Cabang CNS', 'CNS', 'KAPUAS', 'KALTENG'),
    ('Cabang KNU 2', 'KNU 2', 'PALANGKARAYA', 'KALTENG'),
    ('Cabang KNU 3', 'KNU 3', 'PALANGKARAYA', 'KALTENG'),
    ('Cabang PNB', 'PNB', 'SAMPIT', 'KALTENG'),
    ('Cabang PNS', 'PNS', 'PANGKALANBUN', 'KALTENG'),
    ('Cabang SNB', 'SNB', 'MUARA TEWEH', 'KALTENG'),
    # KALTIM
    ('Cabang BI', 'BI', 'BALIKPAPAN', 'KALTIM'),
    ('Cabang BI 2', 'BI 2', 'GROGOT', 'KALTIM'),
    ('Cabang PBB', 'PBB', 'BERAU', 'KALTIM'),
    ('Cabang PBI', 'PBI', 'SAMARINDA', 'KALTIM'),
    ('Cabang PBM', 'PBM', 'SAMARINDA', 'KALTIM'),
    ('Cabang PBM 2', 'PBM 2', 'SAMARINDA', 'KALTIM'),
    ('Cabang PBM 3', 'PBM 3', 'BONTANG', 'KALTIM'),
    ('Cabang PBM 4', 'PBM 4', 'SANGATTA', 'KALTIM'),
    # KALTARA
    ('Cabang PBS 2', 'PBS 2', 'T. SELOR', 'KALTARA'),
]


def main():
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    
    # Get region IDs
    cursor.execute('SELECT id, name FROM regions')
    region_ids = {row[1]: row[0] for row in cursor.fetchall()}
    
    added = 0
    skipped = 0
    
    for name, code, city, region_key in MISSING_BRANCHES:
        region_name = AREA_TO_REGION.get(region_key)
        if not region_name:
            print(f'  SKIP (region not found): {name} ({region_key})')
            skipped += 1
            continue
        region_id = region_ids.get(region_name)
        
        # Check if branch with this name already exists
        cursor.execute('SELECT id FROM branches WHERE name = ?', (name,))
        if cursor.fetchone():
            print(f'  SKIP (exists): {name}')
            skipped += 1
            continue
        
        try:
            cursor.execute(
                'INSERT INTO branches (name, code, city, region_id) VALUES (?, ?, ?, ?)',
                (name, code, city if city else None, region_id)
            )
            bid = cursor.lastrowid
            cursor.execute(
                'INSERT INTO branch_regions (branch_id, region_id) VALUES (?, ?)',
                (bid, region_id)
            )
            added += 1
            print(f'  Added: {name} | {code} | {city or "-"} | {region_key}')
        except sqlite3.IntegrityError as e:
            print(f'  SKIP (integrity error): {name} - {e}')
            skipped += 1
    
    conn.commit()
    
    print(f'\nAdded: {added}, Skipped: {skipped}')
    
    # Final count
    cursor.execute('SELECT COUNT(*) FROM branches')
    print(f'Total branches: {cursor.fetchone()[0]}')
    
    for region_name in ['KALIMANTAN SELATAN', 'KALIMANTAN TENGAH', 'KALIMANTAN TIMUR', 'KALIMANTAN UTARA']:
        region_id = region_ids.get(region_name)
        cursor.execute('''
            SELECT code, name, city FROM branches 
            WHERE region_id = ? 
            ORDER BY code
        ''', (region_id,))
        rows = cursor.fetchall()
        print(f'\n  {region_name} ({len(rows)} branches):')
        for row in rows:
            print(f'    {row[0]} | {row[1]} | {row[2] or "-"}')
    
    conn.close()


if __name__ == '__main__':
    main()
