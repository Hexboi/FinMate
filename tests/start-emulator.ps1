[CmdletBinding()]
param(
    [string]$Sdk = $(if ($env:ANDROID_HOME) { $env:ANDROID_HOME } elseif ($env:ANDROID_SDK_ROOT) { $env:ANDROID_SDK_ROOT } else { throw 'Impostare ANDROID_HOME oppure specificare -Sdk.' }),
    [ValidateRange(5554,5584)][int]$Port = 5582
)
# Isolated Android 16 AVD for the FinMate.
$ErrorActionPreference = 'Stop'
$Sdk = (Resolve-Path -LiteralPath $Sdk).Path
$emu = Join-Path $Sdk 'emulator\emulator.exe'
$adb = Join-Path $Sdk 'platform-tools\adb.exe'
$system = 'system-images\android-36\default\x86_64\'
if (-not (Test-Path -LiteralPath (Join-Path $Sdk ($system+'system.img')))) { throw 'Android 36 x86_64 assente.' }
$accel = & (Join-Path $Sdk 'emulator\emulator-check.exe') accel
if ($LASTEXITCODE -ne 0 -or -not ($accel -match '^0\s*$')) { throw 'Accelerazione non disponibile.' }
$ports = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners().Port
if (($Port % 2) -or $Port -in $ports -or ($Port+1) -in $ports) { throw 'Scegli una porta pari libera.' }
$serial = "emulator-$Port"
$name = 'FinMate3_' + [guid]::NewGuid().ToString('N').Substring(0,10)
$root = Join-Path ([IO.Path]::GetTempPath()) $name
$folder = Join-Path $root 'avd'
$avd = Join-Path $folder "$name.avd"
[void](New-Item -ItemType Directory -Path $root)
[void][IO.Directory]::CreateDirectory($avd)
$utf8 = [Text.UTF8Encoding]::new($false)
[IO.File]::WriteAllLines((Join-Path $folder "$name.ini"),@('avd.ini.encoding=UTF-8',"path=$avd",'target=android-36'),$utf8)
[IO.File]::WriteAllLines((Join-Path $avd 'config.ini'),@(
    "AvdId=$name","avd.ini.displayname=$name",'avd.ini.encoding=UTF-8',
    "image.sysdir.1=$system",'tag.id=default','tag.display=Default','PlayStore.enabled=false',
    'abi.type=x86_64','hw.cpu.arch=x86_64','hw.cpu.ncore=2','hw.ramSize=2048',
    'hw.lcd.width=720','hw.lcd.height=1440','hw.lcd.density=320','hw.mainKeys=no',
    'hw.keyboard=yes','hw.gpu.enabled=yes','hw.gpu.mode=swiftshader','disk.dataPartition.size=6442450944'
),$utf8)

$oldSdk = $env:ANDROID_SDK_ROOT
$oldHome = $env:ANDROID_HOME
$oldAvd = $env:ANDROID_AVD_HOME
$oldEmu = $env:ANDROID_EMULATOR_HOME
try {
    $env:ANDROID_SDK_ROOT = $Sdk
    $env:ANDROID_HOME = $Sdk
    $env:ANDROID_AVD_HOME = $folder
    $env:ANDROID_EMULATOR_HOME = $root
    $proc = Start-Process -FilePath $emu -WorkingDirectory $root -PassThru -WindowStyle Hidden -ArgumentList @(
        '-avd',$name,'-port',$Port,'-accel','on','-no-window','-no-audio','-no-snapshot',
        '-no-boot-anim','-no-metrics','-gpu','swiftshader','-camera-back','none','-camera-front','none'
    ) -RedirectStandardOutput (Join-Path $root 'launch.log') -RedirectStandardError (Join-Path $root 'startup.log')
} finally {
    $env:ANDROID_SDK_ROOT = $oldSdk
    $env:ANDROID_HOME = $oldHome
    $env:ANDROID_AVD_HOME = $oldAvd
    $env:ANDROID_EMULATOR_HOME = $oldEmu
}
Write-Output "AVD $name | $serial | $root | PID $($proc.Id)"
$deadline = [DateTime]::UtcNow.AddMinutes(4)
do {
    Start-Sleep -Seconds 3
    if ($proc.HasExited) { throw "Avvio interrotto. Verifica launch.log e startup.log in $root" }
    $boot = & $adb -s $serial shell getprop sys.boot_completed 2>$null
    if ($LASTEXITCODE -eq 0 -and $boot -eq '1') {
        $qemu = & $adb -s $serial shell getprop ro.kernel.qemu
        $api = & $adb -s $serial shell getprop ro.build.version.sdk
        $identity = & $adb -s $serial emu avd name
        if ($qemu -ne '1' -or $api -ne '36' -or $name -notin $identity) { throw 'Identita emulatore non confermata.' }
        Write-Output "Pronto $serial (API 36). Arresto: adb -s $serial emu kill"
        return
    }
} while ([DateTime]::UtcNow -lt $deadline)
throw "Timeout di avvio. Verifica $root"
