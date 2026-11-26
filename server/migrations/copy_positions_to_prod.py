#!/usr/bin/env python3
"""
Copy positions and position_branches from incentive.dev.sqlite to incentive.sqlite
so the server picks up the imported data.
"""

import sqlite3

DEV_DB = r'C:\software\insetive tracking\server\data\incentive.dev.sqlite'
PROD_DB = r'C:\software\insetive tracking\server\data\incentive.sqlite'


def main():
    dev = sqlite3.connect(DEV_DB)
    prod = sqlite3.connect(PROD_DB)

    dev_cur = dev.cursor()
    prod_cur = prod.cursor()

    # Clear existing positions in prod
    prod_cur.execute('DELETE FROM position_branches')
    prod_cur.execute('DELETE FROM positions')
    prod.commit()

    # Copy positions
    dev_cur.execute('SELECT id, name, sales_code, position_type, join_date, parent_position_id, branch_id, active, created_at, updated_at FROM positions')
    positions = dev_cur.fetchall()
    print(f'Copying {len(positions)} positions...')

    for row in positions:
        prod_cur.execute(
            'INSERT INTO positions (id, name, sales_code, position_type, join_date, parent_position_id, branch_id, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            row
        )
    prod.commit()

    # Copy position_branches
    dev_cur.execute('SELECT position_id, branch_id FROM position_branches')
    pbs = dev_cur.fetchall()
    print(f'Copying {len(pbs)} position-branch mappings...')

    for pb in pbs:
        prod_cur.execute(
            'INSERT INTO position_branches (position_id, branch_id) VALUES (?, ?)',
            pb
        )
    prod.commit()

    # Verify
    prod_cur.execute('SELECT position_type, COUNT(*) FROM positions GROUP BY position_type')
    print('\n=== Positions in incentive.sqlite ===')
    for row in prod_cur.fetchall():
        print(f'  {row[0]}: {row[1]}')

    prod_cur.execute('SELECT COUNT(*) FROM positions')
    print(f'\nTotal positions: {prod_cur.fetchone()[0]}')

    prod_cur.execute('SELECT COUNT(*) FROM position_branches')
    print(f'Total position-branch mappings: {prod_cur.fetchone()[0]}')

    prod_cur.execute('SELECT COUNT(*) FROM positions WHERE branch_id IS NULL')
    print(f'Positions without branch: {prod_cur.fetchone()[0]}')

    # Positions per region
    print('\n=== Positions per region ===')
    for region_name in ['KALIMANTAN SELATAN', 'KALIMANTAN TENGAH', 'KALIMANTAN TIMUR', 'KALIMANTAN UTARA']:
        prod_cur.execute('''
            SELECT r.name, p.position_type, COUNT(*)
            FROM positions p
            LEFT JOIN branches b ON p.branch_id = b.id
            LEFT JOIN regions r ON b.region_id = r.id
            WHERE r.name = ?
            GROUP BY p.position_type
        ''', (region_name,))
        rows = prod_cur.fetchall()
        total = sum(r[2] for r in rows)
        print(f'  {region_name}: {total} total')
        for r in rows:
            print(f'    {r[1]}: {r[2]}')

    dev.close()
    prod.close()
    print('\nCopy selesai!')


if __name__ == '__main__':
    main()
