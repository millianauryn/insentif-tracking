# Daftarkan backup harian ke Windows Task Scheduler (jalankan sekali).
$script = Join-Path $PSScriptRoot 'backup.ps1'
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$script`""
$trigger = New-ScheduledTaskTrigger -Daily -At 2:00am
Register-ScheduledTask -TaskName 'InsetiveDbBackup' -Action $action -Trigger $trigger -Description 'Backup harian DB Insetive (mariadb-dump ke backups/db)' -Force | Out-Null
Write-Host 'Task InsetiveDbBackup terdaftar (harian 02:00). Jalankan manual: Start-ScheduledTask -TaskName InsetiveDbBackup'

# Drill restore mingguan: dump baru + restore uji ke DB sementara (gagal -> task tercatat gagal).
$actionTest = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$script`" -RestoreTest"
$triggerTest = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Sunday -At 3:00am
Register-ScheduledTask -TaskName 'InsetiveDbRestoreTest' -Action $actionTest -Trigger $triggerTest -Description 'Drill restore mingguan DB Insetive (restore ke DB sementara, bandingkan, hapus)' -Force | Out-Null
Write-Host 'Task InsetiveDbRestoreTest terdaftar (Minggu 03:00). Jalankan manual: Start-ScheduledTask -TaskName InsetiveDbRestoreTest'
