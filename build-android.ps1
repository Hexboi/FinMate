[CmdletBinding()]
param(
    [string]$Sdk = $(if ($env:ANDROID_HOME) { $env:ANDROID_HOME } elseif ($env:ANDROID_SDK_ROOT) { $env:ANDROID_SDK_ROOT } else { throw 'Impostare ANDROID_HOME oppure specificare -Sdk.' }),
    [string]$Jdk = $env:JAVA_HOME,
    [switch]$CheckOnly,
    [switch]$Checks
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -AssemblyName System.Security
if (-not $Jdk) { throw 'Impostare JAVA_HOME su JDK 21.' }

function Invoke-AndroidTool {
    param([string]$Program, [string[]]$Arguments)
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "Errore compilazione con $Program (codice $LASTEXITCODE)." }
}

$source = Join-Path $PSScriptRoot 'android'
$tools = Join-Path $Sdk 'build-tools\35.0.0'
$platform = Join-Path $Sdk 'platforms\android-36\android.jar'
$aapt = Join-Path $tools 'aapt2.exe'
$java = Join-Path $Jdk 'bin\java.exe'
$signer = Join-Path $tools 'lib\apksigner.jar'
$workName = '.android-build-' + [guid]::NewGuid().ToString('N')
$work = Join-Path $PSScriptRoot $workName
$classes = Join-Path $work 'classes'
$dex = Join-Path $work 'dex'
$assets = Join-Path $work 'assets'
$resources = Join-Path $work 'resources.zip'
$archive = Join-Path $work 'classes.jar'
$unsigned = Join-Path $work 'unsigned.apk'
$aligned = Join-Path $work 'aligned.apk'
$signed = Join-Path $work 'signed.apk'
$apk = Join-Path $PSScriptRoot 'FinMate-1.0.0.apk'
if ($Checks) { $apk = Join-Path $PSScriptRoot 'tests\FinMate-Checks.apk' }
$manifest = Join-Path $source 'AndroidManifest.xml'

[void](New-Item -ItemType Directory -Path $work)
try {
    foreach ($dir in @($classes, $assets, $dex)) { [void](New-Item -ItemType Directory -Path $dir) }
    foreach ($notice in 'privacy.txt','terms.txt') {
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot "registration\$notice") -Destination (Join-Path $assets $notice)
    }
    foreach ($notice in 'LICENSE','NOTICE') {
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot $notice) -Destination (Join-Path $assets $notice)
    }
    $html = Join-Path $source 'index.html'
    if ((Test-Path -LiteralPath $html -PathType Leaf) -or -not $CheckOnly) {
        $page = [IO.File]::ReadAllText($html)
        foreach ($asset in 'catalog-i18n.js','duplicate-i18n.js','investment-i18n.js','transfer-i18n.js','i18n.js') {
            $content = [IO.File]::ReadAllText((Join-Path $source $asset))
            if ($content -match '</(script|style)' -or !$page.Contains("/* $asset */")) { throw "Traduzioni non valide: $asset" }
            $page = $page.Replace("/* $asset */",$content)
        }
        foreach ($scriptName in @('manual.js','subicons.js','categories.js','category-defaults.js','catalog.js','catalog.css','transfers.js','splits.js','duplicates.js','split-ui.js','duplicate-ui.js','split-ui.css','wallets.js','wallets.css','investments.js','trade-plan.js','investment-ui.js','trade-ui.js','investment.css','links.js','stats.js','analysis.js','analysis.css','budgets.js','budget-ui.js','budget-ui.css','plans.js','navigation.css','controls.css','choices.css','choices.js','months.js','preferences.js','home.js','theme.css','mobile.js','mobile.css')) {
            $marker = "/* $scriptName */"
            $file = $scriptName.Replace('mobile.','personal.')
            $scriptBody = [IO.File]::ReadAllText((Join-Path $source $file))
            if (!$page.Contains($marker) -or $scriptBody -match '</(script|style)') { throw "Asset non valido: $scriptName" }
            $page = $page.Replace($marker,$scriptBody)
        }
        [IO.File]::WriteAllText((Join-Path $assets 'index.html'), $page, [Text.UTF8Encoding]::new($false))
    }

    Invoke-AndroidTool $aapt @('compile','--dir',(Join-Path $source 'res'),'-o',$resources)
    $xml = [IO.File]::ReadAllText($manifest)
    if (!$xml.Contains('package="it.finmate.app"') -or !$xml.Contains('android:authorities="it.finmate.app.sync"')) { throw 'Identità APK FinMate non valida' }
    if ($Checks) {
        $manifest=Join-Path $work 'AndroidManifest.xml'
        $xml=$xml.Replace('it.finmate.app','it.finmate.checks').Replace('<application ', '<application android:testOnly="true" ')
        $runner='<instrumentation android:name="it.finmate.core.IndependentChecks" android:targetPackage="it.finmate.checks"/>'
        [IO.File]::WriteAllText($manifest,$xml.Replace('</manifest>', $runner+'</manifest>'),[Text.UTF8Encoding]::new($false))
    }
    Invoke-AndroidTool $aapt @('link','-I',$platform,'--manifest',$manifest,
        '-A',$assets,'-o',$unsigned,$resources)
    $boot = $platform + ';' + (Join-Path $tools 'core-lambda-stubs.jar')
    $variant = Join-Path $work 'BuildVariant.java'
    $flag = 'true'
    [IO.File]::WriteAllText($variant,"package it.finmate.core; final class BuildVariant { static final boolean PERSONAL=$flag; }",[Text.Encoding]::ASCII)
    $sources = @($variant) + @(Get-ChildItem -LiteralPath (Join-Path $source 'src') -Filter '*.java' -File | ForEach-Object FullName)
    if ($Checks) {
        $sources += @(Get-ChildItem -LiteralPath (Join-Path $PSScriptRoot 'tests') -Filter '*.java' -File | Where-Object Name -in @('IndependentChecks.java','DynamicLedgerCheck.java') | ForEach-Object FullName)
    }
    Invoke-AndroidTool (Join-Path $Jdk 'bin\javac.exe') (@('-encoding','UTF-8','-source','8','-target','8',
        '-Xlint:-options','-bootclasspath',$boot,'-d',$classes) + $sources)
    Invoke-AndroidTool (Join-Path $Jdk 'bin\jar.exe') @('--create','--file',$archive,'-C',$classes,'.')
    Invoke-AndroidTool $java @('-cp',(Join-Path $tools 'lib\d8.jar'),'com.android.tools.r8.D8',
        '--min-api','26','--lib',$platform,'--output',$dex,$archive)

    $zip = [IO.Compression.ZipFile]::Open($unsigned,[IO.Compression.ZipArchiveMode]::Update)
    try {
        [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,(Join-Path $dex 'classes.dex'),'classes.dex')
        if (-not $CheckOnly -and -not $zip.GetEntry('assets/index.html')) { throw 'Asset index.html assente.' }
    } finally { $zip.Dispose() }
    Invoke-AndroidTool (Join-Path $tools 'zipalign.exe') @('-f','4',$unsigned,$aligned)
    if ($CheckOnly) {
        Write-Output 'Verifica sorgenti, risorse e DEX completata senza firma.'
        return
    }

    # Signing material is separate from the AIS application and never goes into the APK assets.
    $local = Join-Path $env:LOCALAPPDATA 'FinMate'
    $signing = Join-Path $local 'android-signing'
    [void][IO.Directory]::CreateDirectory($signing)
    $keystore = Join-Path $signing 'finmate.p12'
    $secret = Join-Path $signing 'password.dpapi'
    $pin = Join-Path $local 'apk.sha256'
    $new = -not (Test-Path -LiteralPath $keystore)
    if ($new -and ((Test-Path -LiteralPath $secret) -or (Test-Path -LiteralPath $pin))) {
        throw 'Firma Android esistente ma incompleta. Ripristinare il keystore originale.'
    }
    if ($env:FINMATE_SIGNING_PASS) { throw 'Variabile temporanea di firma gia in uso.' }
    $scope = [Security.Cryptography.DataProtectionScope]::CurrentUser
    $raw = $null
    try {
        if ($new) {
            $raw = [byte[]]::new(32)
            $random = [Security.Cryptography.RandomNumberGenerator]::Create()
            try { $random.GetBytes($raw) } finally { $random.Dispose() }
            $encrypted = [Security.Cryptography.ProtectedData]::Protect($raw,$null,$scope)
            $file = [IO.File]::Open($secret,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write)
            try { $file.Write($encrypted,0,$encrypted.Length) } finally { $file.Dispose() }
        } else {
            $raw = [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($secret),$null,$scope)
        }
        $env:FINMATE_SIGNING_PASS = [Convert]::ToBase64String($raw)
        if ($new) {
            Invoke-AndroidTool (Join-Path $Jdk 'bin\keytool.exe') @('-genkeypair','-noprompt','-storetype','PKCS12',
                '-keystore',$keystore,'-alias','finmate','-keyalg','RSA','-keysize','3072','-validity','12000',
                '-dname','CN=FinMate','-storepass:env','FINMATE_SIGNING_PASS','-keypass:env','FINMATE_SIGNING_PASS')
        }
        Invoke-AndroidTool $java @('-jar',$signer,'sign','--ks',$keystore,'--ks-key-alias','finmate',
            '--ks-pass','env:FINMATE_SIGNING_PASS','--key-pass','env:FINMATE_SIGNING_PASS',
            '--v4-signing-enabled','false','--out',$signed,$aligned)
    } finally {
        $env:FINMATE_SIGNING_PASS = $null
        if ($null -ne $raw) { [Array]::Clear($raw,0,$raw.Length) }
    }

    $report = Invoke-AndroidTool $java @('-Duser.language=en','-jar',$signer,'verify','--print-certs',$signed)
    $digests = @($report | ForEach-Object {
        if ($_ -match '^Signer #\d+ certificate SHA-256 digest:\s*([a-f0-9]{64})\s*$') { $Matches[1].ToLowerInvariant() }
    })
    if ($digests.Count -ne 1) { throw 'Certificato di firma Android non identificato.' }
    if (Test-Path -LiteralPath $pin) {
        if ([IO.File]::ReadAllText($pin).Trim() -ne $digests[0]) { throw 'Firma diversa da quella gia registrata.' }
    } else {
        [IO.File]::WriteAllText($pin,$digests[0],[Text.Encoding]::ASCII)
    }
    if (Test-Path -LiteralPath $apk) { [IO.File]::Replace($signed,$apk,(Join-Path $work 'previous.apk')) }
    else { [IO.File]::Move($signed,$apk) }
    Write-Output "$([IO.Path]::GetFileName($apk)) compilato e firma verificata."
} finally {
    # Delete only the randomly named staging directory created for this invocation.
    $resolved = (Resolve-Path -LiteralPath $work).Path
    if ((Split-Path -Parent $resolved) -eq $PSScriptRoot -and (Split-Path -Leaf $resolved) -eq $workName) {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
