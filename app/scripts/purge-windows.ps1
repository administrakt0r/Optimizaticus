param(
    [switch]$WipeBackups
)

$ErrorActionPreference = 'SilentlyContinue'
Start-Sleep -Milliseconds 700

$localData = Join-Path $env:LOCALAPPDATA 'Optimizaticus'
$roamingData = Join-Path $env:APPDATA 'Optimizaticus'
$tempData = Join-Path $env:TEMP 'Optimizaticus'

Remove-Item -Path $roamingData -Recurse -Force
Remove-Item -Path $tempData -Recurse -Force

if ($WipeBackups) {
    Remove-Item -Path $localData -Recurse -Force
} else {
    Remove-Item -Path (Join-Path $localData 'logs') -Recurse -Force
}

$startMenu = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Optimizaticus.lnk'
$desktopLnk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Optimizaticus.lnk'
Remove-Item -Path $startMenu -Force
Remove-Item -Path $desktopLnk -Force

Remove-Item -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Optimizaticus' -Recurse -Force
Write-Output 'Optimizaticus Windows purge complete.'
