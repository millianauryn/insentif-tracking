import shutil
import os
import sqlite3

dev = r'C:\software\insetive tracking\server\data\incentive.dev.sqlite'
prod = r'C:\software\insetive tracking\server\data\incentive.sqlite'

# Copy dev database over production database
shutil.copy2(dev, prod)
print('Copied incentive.dev.sqlite -> incentive.sqlite')

# Delete WAL/SHM files if they exist
for ext in ['-wal', '-shm']:
    f = prod + ext
    if os.path.exists(f):
        os.remove(f)
        print(f'Deleted {f}')
    else:
        print(f'{f} not found (ok)')

# Verify
conn = sqlite3.connect(prod)
cursor = conn.cursor()
cursor.execute('SELECT COUNT(*) FROM branches')
print(f'Branches: {cursor.fetchone()[0]}')
cursor.execute('SELECT COUNT(*) FROM positions')
print(f'Positions: {cursor.fetchone()[0]}')
cursor.execute('SELECT COUNT(*) FROM position_branches')
print(f'Position-branch mappings: {cursor.fetchone()[0]}')
conn.close()
print('Database verified and ready.')
