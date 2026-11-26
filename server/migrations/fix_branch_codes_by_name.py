#!/usr/bin/env python3
"""
Update branch codes by matching branch names to Excel company codes.
Uses known name-to-code mapping from Excel data.
"""

import sqlite3

DB_PATH = r'C:\software\insetive tracking\server\data\incentive.dev.sqlite'

# Name-to-code mapping from Excel data (company code → cabang name)
# Built from the Excel reference columns and known cabang data
NAME_TO_CODE = {
    # KALSEL
    'PT. PULAU BARU JAYA': 'PBJ',
    'PT. PULAU BARU JAYA 2': 'PBJ 2',
    'PT. PULAU BARU JAYA 3': 'PBJ 3',
    'CV. PUTRA NIAGA MAKMUR': 'NSJ',
    'UNI HOREKA': 'HOREKA',
    'UNILEVER': 'UNILEVER',
    'BSJ': 'BSJ',
    'BSJ 2': 'BSJ 2',
    # KALTENG
    'PT. KAHAYAN NIAGA UTAMA': 'KNU',
    # KALTIM
    'PT. PULAU BARU MANDIRI': 'PBM',
    # KALTARA
    'PT PULAU BARU SENTOSA': 'PBS',
}

# Additional mappings for branches without city data
# These match by branch name pattern
ADDITIONAL_NAME_TO_CODE = {
    'PT Baru Indah': 'BPP',
    'PT Baru Indah (Grogot)': 'BPP2',
    'PT Bintang Sinar Jaya': 'BTL',
    'PT Bintang Sinar Jaya 2': 'BTL2',
    'PT Cahaya Niaga Semesta': 'KPS',
    'PT Kahayan Niaga Utama 1': 'PLK',
    'PT Kahayan Niaga Utama 2': 'PLK2',
    'PT Kahayan Niaga Utama 3': 'PLK3',
    'PT Laut Indah Baru 1': 'BRB',
    'PT Laut Indah Baru 2': 'BRB2',
    'PT Laut Indah Jaya': 'BJM3',
    'PT Niaga Sinar Jaya': 'TJN',
    'PT Pulau Baru Indah': 'SMD4',
    'PT Pulau Baru Jaya 1': 'BJM',
    'PT Pulau Baru Jaya 2': 'BJM4',
    'PT Pulau Baru Jaya 3': 'BJM5',
    'PT Pulau Baru Mandiri (Bontang)': 'SMD3',
    'PT Pulau Baru Mandiri (Sangatta)': 'SMD5',
    'PT Pulau Baru Mandiri 1': 'SMD',
    'PT Pulau Baru Mandiri 2': 'SMD2',
    'PT Pulau Baru Sentosa (Berau)': 'BRU',
    'PT Pulau Baru Sentosa (Tarakan)': 'TRK',
    'PT Pulau Indah Jaya 1': 'BJM2',
    'PT Pulau Indah Jaya 2': 'BJM6',
    'PT Putra Niaga Bersama 1': 'SPT',
    'PT Putra Niaga Bersama 2': 'SPT2',
    'PT Putra Niaga Sejahtera': 'PBN',
    'PT Surya Niaga Bersama': 'MTW',
    'PT Usaha Jaya Indah': 'BJB',
    'PT Usaha Jaya Indah 2': 'BJB2',
    'PT Usaha Niaga Indah': 'BJM7',
    'PT.Pulau Baru Sentosa (Tanjung Selor)': 'TRK2',
    'Pulau Baru Group': 'BJM',
    'Pulau Baru Jaya-MM': 'BJM-MM',
    'Pulau Indah Jaya-MM': 'BJM2-MM',
}


def main():
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    
    # Get all branches
    cursor.execute('SELECT id, code, name, region_id FROM branches')
    branches = cursor.fetchall()
    
    # Get region names
    cursor.execute('SELECT id, name FROM regions')
    regions = {row[0]: row[1] for row in cursor.fetchall()}
    
    all_mappings = {**NAME_TO_CODE, **ADDITIONAL_NAME_TO_CODE}
    
    updated = 0
    not_matched = []
    
    for bid, old_code, name, region_id in branches:
        region_name = regions.get(region_id, 'Unknown')
        
        # Try exact match first
        new_code = all_mappings.get(name)
        
        if not new_code:
            # Try case-insensitive match
            for key, val in all_mappings.items():
                if key.lower() == name.lower():
                    new_code = val
                    break
        
        if new_code and new_code != old_code:
            cursor.execute(
                'UPDATE branches SET code = ? WHERE id = ?',
                (new_code, bid)
            )
            updated += 1
            print(f'  Updated id={bid}: "{name}" code {old_code} → {new_code} ({region_name})')
        elif new_code == old_code:
            pass  # Already correct
        else:
            not_matched.append((bid, old_code, name, region_name))
    
    conn.commit()
    
    print(f'\nUpdated: {updated} branches')
    print(f'Not matched: {len(not_matched)}')
    for b in not_matched:
        print(f'  id={b[0]} code="{b[1]}" name="{b[2]}" region="{b[3]}"')
    
    # Final verification
    print('\n=== Final branches by region ===')
    for region_name in ['KALIMANTAN SELATAN', 'KALIMANTAN TENGAH', 'KALIMANTAN TIMUR', 'KALIMANTAN UTARA']:
        cursor.execute('''
            SELECT r.name, b.code, b.name 
            FROM branches b 
            JOIN regions r ON b.region_id = r.id 
            WHERE r.name = ? 
            ORDER BY b.code
        ''', (region_name,))
        rows = cursor.fetchall()
        print(f'\n  {region_name} ({len(rows)} branches):')
        for row in rows:
            print(f'    {row[1]} | {row[2]}')
    
    conn.close()


if __name__ == '__main__':
    main()
