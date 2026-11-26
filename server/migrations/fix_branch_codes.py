#!/usr/bin/env python3
"""
Update branch codes in incentive.dev.sqlite to match Excel company codes.
Matches by city + region, then updates the code column.
"""

import sqlite3
import openpyxl

EXCEL_PATH = r'C:\Users\pbj\Downloads\data sales, spv, dan cabang (1).xlsx'
DB_PATH = r'C:\software\insetive tracking\server\data\incentive.dev.sqlite'

AREA_TO_REGION = {
    'KALSEL': 'KALIMANTAN SELATAN',
    'KALTENG': 'KALIMANTAN TENGAH',
    'KALTIM': 'KALIMANTAN TIMUR',
    'KALTARA': 'KALIMANTAN UTARA',
}

# Build city -> company_code mapping per region from Excel reference columns
# Row 2 has: COMPANY CODE, CITY pairs per region
# KALSEL: col 6-7, KALTENG: col 8-9, KALTIM: col 10-11, KALTARA: col 12-13
def build_city_code_map():
    wb = openpyxl.load_workbook(EXCEL_PATH, read_only=True)
    ws = wb['Sheet1']
    
    city_code_map = {}  # (region_name, city) -> company_code
    
    for row in ws.iter_rows(min_row=3, values_only=True):
        # KALSEL: index 6 (code), 7 (city)
        if row[6] and row[7]:
            city_code_map[('KALIMANTAN SELATAN', str(row[7]).strip().upper())] = str(row[6]).strip()
        # KALTENG: index 8 (code), 9 (city)
        if row[8] and row[9]:
            city_code_map[('KALIMANTAN TENGAH', str(row[9]).strip().upper())] = str(row[8]).strip()
        # KALTIM: index 10 (code), 11 (city)
        if row[10] and row[11]:
            city_code_map[('KALIMANTAN TIMUR', str(row[11]).strip().upper())] = str(row[10]).strip()
        # KALTARA: index 12 (code), 13 (city)
        if row[12] and row[13]:
            city_code_map[('KALIMANTAN UTARA', str(row[13]).strip().upper())] = str(row[12]).strip()
    
    return city_code_map


def main():
    city_code_map = build_city_code_map()
    print(f'City-code mappings from Excel: {len(city_code_map)}')
    for key in sorted(city_code_map.keys()):
        print(f'  {key[0]} | {key[1]} → {city_code_map[key]}')
    
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    
    # Get regions
    cursor.execute('SELECT id, name FROM regions')
    regions = {row[1]: row[0] for row in cursor.fetchall()}
    
    # Get all branches
    cursor.execute('SELECT id, code, name, city, region_id FROM branches')
    branches = cursor.fetchall()
    
    updated = 0
    not_matched = []
    
    for bid, old_code, name, city, region_id in branches:
        # Find region name
        region_name = None
        for rname, rid in regions.items():
            if rid == region_id:
                region_name = rname
                break
        
        if not region_name or not city:
            not_matched.append((bid, old_code, name, city, region_name))
            continue
        
        # Look up company code from city
        lookup_key = (region_name, city.strip().upper())
        new_code = city_code_map.get(lookup_key)
        
        if new_code and new_code != old_code:
            cursor.execute(
                'UPDATE branches SET code = ? WHERE id = ?',
                (new_code, bid)
            )
            updated += 1
            print(f'  Updated branch id={bid}: "{name}" code {old_code} → {new_code} ({region_name}, {city})')
        elif new_code == old_code:
            pass  # Already correct
        else:
            not_matched.append((bid, old_code, name, city, region_name))
    
    conn.commit()
    
    print(f'\nUpdated: {updated} branches')
    print(f'Not matched: {len(not_matched)}')
    for b in not_matched:
        print(f'  id={b[0]} code="{b[1]}" name="{b[2]}" city="{b[3]}" region="{b[4]}"')
    
    # Verify: show branches by region with new codes
    print('\n=== Branches by region (after update) ===')
    for region_name in ['KALIMANTAN SELATAN', 'KALIMANTAN TENGAH', 'KALIMANTAN TIMUR', 'KALIMANTAN UTARA']:
        region_id = regions.get(region_name)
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
