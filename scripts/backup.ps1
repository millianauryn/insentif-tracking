# Backup DB terjadwal: dump MariaDB (container) -> backups/db/db-YYYYMMDD-HHMM.sql.gz, retensi N terakhir.
# RestoreTest: bangun DB sementara insetive_restore_test dari dump terbaru, bandingkan, lalu hapus.
param(
  [string]$OutDir = "",
  [int]$Keep = 14,
  [switch]$RestoreTest
)
$ErrorActionPreference = 'Stop'
if (-not $OutDir) { $OutDir = Join-Path $PSScriptRoot '..\backups\db' }
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

# Kredensial dari .env bila ada (fallback default development).
$pwdDb = $env:MARIADB_PASSWORD; if (-not $pwdDb) { $pwdDb = 'insetive_2026' }
$rootPwd = $env:MARIADB_ROOT_PASSWORD; if (-not $rootPwd) { $rootPwd = '' }
$envPath = Join-Path $PSScriptRoot '..\.env'
if (Test-Path $envPath) {
  foreach ($line in Get-Content $envPath) {
    if ($line -match '^MARIADB_PASSWORD=(.+)$') { $pwdDb = $Matches[1].Trim() }
    if ($line -match '^MARIADB_ROOT_PASSWORD=(.+)$') { $rootPwd = $Matches[1].Trim() }
  }
}

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$name = "db-$stamp.sql.gz"
$hostPath = Join-Path $OutDir $name
Write-Host "Dump database -> $hostPath"
docker exec insetive-mariadb sh -c "mariadb-dump -uinsetive -p'$pwdDb' --single-transaction --routines insetive | gzip > /tmp/insetive-backup.sql.gz"
if ($LASTEXITCODE -ne 0) { throw "mariadb-dump gagal (exit $LASTEXITCODE)" }
docker cp "insetive-mariadb:/tmp/insetive-backup.sql.gz" $hostPath
if ($LASTEXITCODE -ne 0) { throw "docker cp gagal (exit $LASTEXITCODE)" }
$size = [Math]::Round((Get-Item $hostPath).Length / 1KB)
Write-Host "Selesai: $name ($size KB)"

# Retensi: sisakan $Keep berkas terbaru.
$files = Get-ChildItem $OutDir -Filter 'db-*.sql.gz' | Sort-Object LastWriteTime -Descending
if ($files.Count -gt $Keep) {
  $files | Select-Object -Skip $Keep | ForEach-Object { Write-Host "Hapus lama: $($_.Name)"; Remove-Item $_.FullName -Force }
}

if ($RestoreTest) {
  Write-Host '== Uji restore ke database sementara =='
  docker exec insetive-mariadb mariadb -uroot -p"$rootPwd" -e "DROP DATABASE IF EXISTS insetive_restore_test; CREATE DATABASE insetive_restore_test;"
  if ($LASTEXITCODE -ne 0) { throw "Buat DB sementara gagal (exit $LASTEXITCODE)" }
  docker cp $hostPath "insetive-mariadb:/tmp/insetive-restore.sql.gz"
  docker exec insetive-mariadb sh -c "gunzip -c /tmp/insetive-restore.sql.gz | mariadb -uroot -p'$rootPwd' insetive_restore_test"
  if ($LASTEXITCODE -ne 0) { throw "Restore gagal (exit $LASTEXITCODE)" }
  $src = docker exec insetive-mariadb mariadb -uinsetive -p"$pwdDb" -N -e "SELECT COUNT(*) FROM insetive.incentive_documents;"
  $dst = docker exec insetive-mariadb mariadb -uroot -p"$rootPwd" -N -e "SELECT COUNT(*) FROM insetive_restore_test.incentive_documents;"
  Write-Host "Dokumen sumber=$src restore=$dst"
  docker exec insetive-mariadb mariadb -uroot -p"$rootPwd" -e "DROP DATABASE insetive_restore_test;"
  if ("$src".Trim() -ne "$dst".Trim()) { throw 'Jumlah dokumen hasil restore tidak sama dengan sumber!' }
  Write-Host 'Uji restore LOLOS (jumlah dokumen sama, DB sementara sudah dihapus).'
}
