# Daftarkan backup harian ke Windows Task Scheduler (jalankan sekali).
$script = Join-Path $PSScriptRoot 'backup.ps1'
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$script`""
$trigger = New-ScheduledTaskTrigger -Daily -At 2:00am
Register-ScheduledTask -TaskName 'InsetiveDbBackup' -Action $action -Trigger $trigger -Description 'Backup harian DB Insetive (mariadb-dump ke backups/db)' -Force | Out-Null
Write-Host 'Task InsetiveDbBackup terdaftar (harian 02:00). Jalankan manual: Start-ScheduledTask -TaskName InsetiveDbBackup'
