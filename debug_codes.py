import sqlite3
import openpyxl
import re

EXCEL_PATH = r'C:\Users\pbj\Downloads\data sales, spv, dan cabang (1).xlsx'
DB_PATH = r'C:\software\insetive tracking\server\data\incentive.dev.sqlite'

AREA_TO_REGION = {
    'KALSEL': 'KALIMANTAN SELATAN',
    'KALTENG': 'KALIMANTAN TENGAH',
    'KALTIM': 'KALIMANTAN TIMUR',
    'KALTARA': 'KALIMANTAN UTARA',
}

def normalize_company_code(code):
    if not code:
        return ''
    code = str(code).strip()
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
    return COMPANY_CODE_TO_BRANCH.get(code, code)

def normalize_code(code):
    if not code:
        return ''
    return str(code).replace(' ', '').upper()

# Load Excel company codes
wb = openpyxl.load_workbook(EXCEL_PATH, read_only=True)
ws = wb['Sheet1']
emp_codes = set()
for row in ws.iter_rows(min_row=3, values_only=True):
    if not row[0]:
        continue
    cc = normalize_company_code(row[1])
    if cc:
        emp_codes.add(normalize_code(cc))

print(f'Unique employee company codes (normalized): {len(emp_codes)}')
print(sorted(emp_codes))
print()

# Load DB branch codes
conn = sqlite3.connect(DB_PATH)
cursor = conn.cursor()
cursor.execute('SELECT id, code, region_id FROM branches WHERE code IS NOT NULL AND code != ""')
db_codes = {}
for bid, code, rid in cursor.fetchall():
    # Find area
    cursor2 = conn.cursor()
    cursor2.execute('SELECT name FROM regions WHERE id = ?', (rid,))
    r = cursor2.fetchone()
    area = None
    for ac, rn in AREA_TO_REGION.items():
        if rn == r[0]:
            area = ac
            break
    key = (normalize_code(code), area)
    db_codes[key] = (bid, code, r[0] if r else None)

print(f'Unique branch codes in DB: {len(db_codes)}')
for key in sorted(db_codes.keys()):
    print(f'  {key[0]} | area={key[1]} | bid={db_codes[key][0]} | code="{db_codes[key][1]}" | region="{db_codes[key][2]}"')

print()
print('Matching:')
matched = 0
for cc in sorted(emp_codes):
    found = False
    for (bcode, area) in db_codes:
        if bcode == cc:
            # Check if any employee with this code has this area
            found = True
            matched += 1
            print(f'  {cc} matches branch {db_codes[(bcode, area)][1]} (area={area})')
            break
    if not found:
        print(f'  {cc} - NO MATCH')

print(f'\nMatched: {matched} / {len(emp_codes)}')

conn.close()
