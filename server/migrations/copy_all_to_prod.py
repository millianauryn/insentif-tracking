#!/usr/bin/env python3
"""
Copy branches, branch_regions, positions, position_branches from incentive.dev.sqlite to incentive.sqlite
"""

import sqlite3

DEV_DB = r'C:\software\insetive tracking\server\data\incentive.dev.sqlite'
PROD_DB = r'C:\software\insetive tracking\server\data\incentive.sqlite'


def main():
    dev = sqlite3.connect(DEV_DB)
    prod = sqlite3.connect(PROD_DB)

    dev_cur = dev.cursor()
    prod_cur = prod.cursor()

    # Copy regions
    prod_cur.execute('DELETE FROM branch_regions')
    prod_cur.execute('DELETE FROM position_branches')
    prod_cur.execute('DELETE FROM positions')
    prod_cur.execute('DELETE FROM branches')
    prod.commit()

    dev_cur.execute('SELECT id, name, is_active, created_at FROM regions')
    regions = dev_cur.fetchall()
    for r in regions:
        prod_cur.execute('INSERT OR IGNORE INTO regions (id, name, is_active, created_at) VALUES (?, ?, ?, ?)', r)
    prod.commit()
    print(f'Copied {len(regions)} regions')

    # Copy branches
    dev_cur.execute('SELECT id, name, code, address, city, region_id, is_active, created_at FROM branches')
    branches = dev_cur.fetchall()
    for b in branches:
        prod_cur.execute('INSERT OR IGNORE INTO branches (id, name, code, address, city, region_id, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', b)
    prod.commit()
    print(f'Copied {len(branches)} branches')

    # Copy branch_regions
    dev_cur.execute('SELECT branch_id, region_id FROM branch_regions')
    brs = dev_cur.fetchall()
    for br in brs:
        prod_cur.execute('INSERT OR IGNORE INTO branch_regions (branch_id, region_id) VALUES (?, ?)', br)
    prod.commit()
    print(f'Copied {len(brs)} branch-region mappings')

    # Copy positions
    dev_cur.execute('SELECT id, name, sales_code, position_type, join_date, parent_position_id, branch_id, active, created_at, updated_at FROM positions')
    positions = dev_cur.fetchall()
    for p in positions:
        prod_cur.execute('INSERT INTO positions (id, name, sales_code, position_type, join_date, parent_position_id, branch_id, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', p)
    prod.commit()
    print(f'Copied {len(positions)} positions')

    # Copy position_branches
    dev_cur.execute('SELECT position_id, branch_id FROM position_branches')
    pbs = dev_cur.fetchall()
    for pb in pbs:
        prod_cur.execute('INSERT OR IGNORE INTO position_branches (position_id, branch_id) VALUES (?, ?)', pb)
    prod.commit()
    print(f'Copied {len(pbs)} position-branch mappings')

    # Verify
    print('\n=== VERIFICATION ===')
    prod_cur.execute('SELECT COUNT(*) FROM branches')
    print(f'Branches: {prod_cur.fetchone()[0]}')
    prod_cur.execute('SELECT COUNT(*) FROM positions')
    print(f'Positions: {prod_cur.fetchone()[0]}')
    prod_cur.execute('SELECT COUNT(*) FROM position_branches')
    print(f'Position-branch mappings: {prod_cur.fetchone()[0]}')
    prod_cur.execute('SELECT COUNT(*) FROM positions WHERE branch_id IS NULL')
    print(f'Positions without branch: {prod_cur.fetchone()[0]}')

    print('\n=== Positions per region ===')
    for region_name in ['KALIMANTAN SELATAN', 'KALIMANTAN TENGAH', 'KALIMANTAN TIMUR', 'KALIMANTAN UTARA']:
        prod_cur.execute('''
            SELECT p.position_type, COUNT(*)
            FROM positions p
            LEFT JOIN branches b ON p.branch_id = b.id
            LEFT JOIN regions r ON b.region_id = r.id
            WHERE r.name = ?
            GROUP BY p.position_type
        ''', (region_name,))
        rows = prod_cur.fetchall()
        total = sum(r[1] for r in rows)
        print(f'  {region_name}: {total} total')
        for r in rows:
            print(f'    {r[0]}: {r[1]}')

    dev.close()
    prod.close()
    print('\nCopy selesai!')


if __name__ == '__main__':
    main()
