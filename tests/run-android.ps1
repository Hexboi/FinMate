[CmdletBinding()]
param(
    [string]$Sdk = $(if ($env:ANDROID_HOME) { $env:ANDROID_HOME } elseif ($env:ANDROID_SDK_ROOT) { $env:ANDROID_SDK_ROOT } else { throw 'Impostare ANDROID_HOME oppure specificare -Sdk.' }),
    [ValidatePattern('^emulator-[0-9]{4}$')][string]$Serial='emulator-5582'
)
$ErrorActionPreference='Stop'
$root=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$Sdk=(Resolve-Path -LiteralPath $Sdk).Path
$adb=Join-Path $Sdk 'platform-tools\adb.exe'
function Invoke-FinMateEmulator {
    $out=& $adb -s $Serial @args
    if($LASTEXITCODE -ne 0){throw 'Comando ADB sul dispositivo simulato non riuscito.'}
    return $out
}
function Confirm-FinMateEmulator {
    $name=(Invoke-FinMateEmulator emu avd name | Select-Object -First 1).Trim()
    if($name -notmatch '^FinMate3_[0-9a-f]{10}$' -or (Invoke-FinMateEmulator shell getprop ro.kernel.qemu) -ne '1'){
        throw 'Avviare esclusivamente un AVD temporaneo di FinMate.'
    }
    $dir=Join-Path ([IO.Path]::GetTempPath()) $name
    if(!(Test-Path -LiteralPath (Join-Path $dir "avd\$name.avd\config.ini"))){throw 'AVD non riconosciuto.'}
}
Confirm-FinMateEmulator
& (Join-Path $root 'build-android.ps1') -Sdk $Sdk -Checks
$apk=Join-Path $PSScriptRoot 'FinMate-Checks.apk'
$tool=Join-Path $Sdk 'build-tools\35.0.0\aapt2.exe'
$badging=& $tool dump badging $apk
if($LASTEXITCODE -ne 0 -or !$badging[0].StartsWith("package: name='it.finmate.checks' ")){
    throw 'Pacchetto strumentato errato.'
}
Confirm-FinMateEmulator
Invoke-FinMateEmulator install --no-incremental -t -r $apk
Invoke-FinMateEmulator shell pm clear it.finmate.checks
$result=Invoke-FinMateEmulator shell am instrument -w -r it.finmate.checks/it.finmate.core.IndependentChecks
$result
if($result -notcontains 'INSTRUMENTATION_RESULT: stream=PASS FinMate' -or $result -notcontains 'INSTRUMENTATION_CODE: -1'){
    throw 'Collaudo Android fallito.'
}
