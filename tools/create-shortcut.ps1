$desktop = [Environment]::GetFolderPath('Desktop')
$ws = New-Object -ComObject WScript.Shell
$shortcutPath = Join-Path $desktop '译范 · 四标准翻译工作台.lnk'
$shortcut = $ws.CreateShortcut($shortcutPath)
$shortcut.TargetPath = 'F:\TranslationStandardsStudio\start-yifan.bat'
$shortcut.WorkingDirectory = 'F:\TranslationStandardsStudio'
$shortcut.IconLocation = 'F:\TranslationStandardsStudio\public\assets\icon.ico,0'
$shortcut.WindowStyle = 7
$shortcut.Description = '按 GB/T 19363.1、EN 15038、ASTM F2575、JTF 指南生成并标注译文'
$shortcut.Save()
Write-Host "Shortcut created: $shortcutPath"
