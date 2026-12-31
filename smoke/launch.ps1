$ErrorActionPreference = 'Stop'
function Check($name, $cond) { Write-Host "CHECK $name : $cond"; if (-not $cond) { $script:failed = $true } }
$run = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$legacy = '落日錄播 · LangLive VOD'
$data = "$env:APPDATA\langlive-vod\data"; New-Item -ItemType Directory -Force $data, C:\smoke\a, C:\smoke\b, C:\smoke\rec | Out-Null
if (-not (Test-Path $run)) { New-Item $run -Force | Out-Null }
$settings = '{"theme":"dracula","outputDir":"C:\\smoke\\rec","format":"TS","autoRemuxToMp4":true,"deleteTsAfterRemux":true,"segmentEnabled":false,"segmentSeconds":1800,"minDiskSpaceGb":2,"pollIntervalSec":30,"ffmpegPath":"","proxyUrl":"","cookie":"","desktopNotify":false,"webhook":{"enabled":false,"type":"discord","url":"","telegramBotToken":"","telegramChatId":""},"minimizeToTray":true,"launchAtLogin":true}'
$rooms = '[{"id":"r1","roomId":"1000001","rawInput":"1000001","anchorName":"測試主播","autoMonitor":false}]'
$utf8 = New-Object System.Text.UTF8Encoding $false
[IO.File]::WriteAllText("$data\settings.json", $settings, $utf8); [IO.File]::WriteAllText("$data\rooms.json", $rooms, $utf8)
Set-ItemProperty $run $legacy '"C:\old\v1.exe" --autostart'
$exe = 'C:\smoke\a\LangLive-VOD-2.0.0-x64-portable.exe'
Copy-Item dist\release\LangLive-VOD-2.0.0-x64-portable.exe $exe
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = '--remote-debugging-port=9222'
$p = Start-Process $exe -PassThru; Start-Sleep 30
Check 'still running' (-not $p.HasExited)
$k = Get-Item $run
Check 'v1 autostart removed' ($null -eq $k.GetValue($legacy))
Check 'v2 autostart taken over' ($k.GetValue('LangLiveVOD') -eq "`"$exe`" --autostart")
$ff = Get-ChildItem "$env:LOCALAPPDATA\langlive-vod\ffmpeg" -Recurse -Filter ffmpeg.exe
Check 'ffmpeg extracted' (@($ff).Count -eq 1 -and (Get-FileHash $ff.FullName).Hash -eq (Get-FileHash build\ffmpeg\ffmpeg.exe).Hash)
Check 'window title' ($p.Refresh() -or (Get-Process -Id $p.Id).MainWindowTitle -like '*LangLive VOD*')
node smoke\ui.mjs; Check 'ui and v1 data' ($LASTEXITCODE -eq 0)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$b = [Windows.Forms.Screen]::PrimaryScreen.Bounds; $bmp = New-Object Drawing.Bitmap $b.Width, $b.Height
[Drawing.Graphics]::FromImage($bmp).CopyFromScreen(0, 0, 0, 0, $bmp.Size); $bmp.Save("$PWD\smoke\screen.png")
$second = Start-Process $exe -PassThru; Start-Sleep 5
Check 'single instance' ($second.HasExited -and -not $p.HasExited)
Stop-Process -Id $p.Id -Force; Start-Sleep 3
$moved = 'C:\smoke\b\LangLive-VOD-2.0.0-x64-portable.exe'; Move-Item $exe $moved
$p = Start-Process $moved -PassThru; Start-Sleep 10
Check 'autostart path follows moved exe' ((Get-Item $run).GetValue('LangLiveVOD') -eq "`"$moved`" --autostart")
Stop-Process -Id $p.Id -Force
if ($failed) { exit 1 }
