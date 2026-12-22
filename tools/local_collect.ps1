# data.go.kr 가 GitHub(해외) 러너에서 타임아웃 → 국내 PC 에서 시설·배출 수집 (작업 스케줄러 TodayClosed_Collect)
$ErrorActionPreference = 'Continue'
if (Test-Path "$HOME\Desktop\USER_STOPPED.txt") { exit 0 }
$line = Get-Content "$HOME\Desktop\수익_준비\정보서비스_관리자.txt" -Encoding utf8 | Where-Object { $_ -like 'INGEST_KEY*' }
$env:INGEST_KEY = ($line -split ':\s*', 2)[1].Trim()
$env:SITE_URL = 'https://today-closed.sung2011103.workers.dev'
$env:CUDA_VISIBLE_DEVICES = '-1'
Set-Location "$PSScriptRoot\..\collect"
$log = "$PSScriptRoot\local_collect.log"
$out = & python -X utf8 facilities.py facilities waste 2>&1 | Out-String
$code = $LASTEXITCODE
Add-Content $log ("{0} exit={1} {2}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm'), $code, (($out -split "`n" | Where-Object { $_ -match 'OK|FAIL' }) -join ' | ')) -Encoding utf8
