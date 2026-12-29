param(
 [string]$Jdk = $env:JAVA_HOME,
 [string]$BuildTools = $env:ANDROID_BUILD_TOOLS,
 [string]$AndroidJar = $env:ANDROID_JAR
)
$ErrorActionPreference = 'Stop'
foreach ($file in @("$Jdk/bin/javac.exe", "$BuildTools/aapt2.exe", $AndroidJar)) {
 if (-not $file -or -not (Test-Path -LiteralPath $file -PathType Leaf)) { throw 'Set -Jdk, -BuildTools and -AndroidJar as described in README.md.' }
}
$taskJdk = $Jdk
$project = Split-Path $PSScriptRoot -Parent
$build = Join-Path $project ('build/' + [guid]::NewGuid().ToString())
$Toolchain = Join-Path $project '.local-signing'
New-Item -ItemType Directory -Force $Toolchain | Out-Null
$classes = Join-Path $build 'classes'
$dex = Join-Path $build 'dex'
$assets = Join-Path $build 'assets'
New-Item -ItemType Directory -Force $build,$classes,$dex,$assets | Out-Null
Copy-Item -LiteralPath (Join-Path $project 'public') -Destination $assets -Recurse -Force
& (Join-Path $buildTools 'aapt2.exe') compile --dir (Join-Path $PSScriptRoot 'res') -o (Join-Path $build 'resources.zip')
if ($LASTEXITCODE -ne 0) { throw 'Android resource compilation failed.' }
& (Join-Path $buildTools 'aapt2.exe') link -o (Join-Path $build 'unsigned.apk') -I $androidJar --manifest (Join-Path $PSScriptRoot 'AndroidManifest.xml') -A $assets --min-sdk-version 33 --target-sdk-version 36 (Join-Path $build 'resources.zip')
if ($LASTEXITCODE -ne 0) { throw 'Android resource linking failed.' }
$sources = @(Get-ChildItem -LiteralPath (Join-Path $PSScriptRoot 'src') -Filter '*.java' -Recurse | ForEach-Object FullName)
& (Join-Path $taskJdk 'bin/javac.exe') --release 11 -encoding UTF-8 -classpath $androidJar -d $classes @sources
if ($LASTEXITCODE -ne 0) { throw 'Java compilation failed.' }
$classFiles = @(Get-ChildItem -LiteralPath $classes -Filter '*.class' -Recurse | ForEach-Object FullName)
& (Join-Path $taskJdk 'bin/java.exe') -cp (Join-Path $buildTools 'lib/d8.jar') com.android.tools.r8.D8 --release --min-api 33 --lib $androidJar --output $dex @classFiles
if ($LASTEXITCODE -ne 0) { throw 'DEX compilation failed.' }
& (Join-Path $taskJdk 'bin/jar.exe') uf (Join-Path $build 'unsigned.apk') -C $dex classes.dex
if ($LASTEXITCODE -ne 0) { throw 'APK packaging failed.' }
& (Join-Path $buildTools 'zipalign.exe') -f -p 4 (Join-Path $build 'unsigned.apk') (Join-Path $build 'aligned.apk')
if ($LASTEXITCODE -ne 0) { throw 'APK alignment failed.' }
$keystore = Join-Path $Toolchain 'stride-release.keystore'
$passwordFile = Join-Path $Toolchain 'stride-signing-password.txt'
if (-not (Test-Path -LiteralPath $keystore)) {
 $secretBytes = New-Object byte[] 32
 [Security.Cryptography.RandomNumberGenerator]::Fill($secretBytes)
 [Convert]::ToBase64String($secretBytes) | Set-Content -LiteralPath $passwordFile -NoNewline
 & (Join-Path $taskJdk 'bin/keytool.exe') -genkeypair -keystore $keystore -alias stride -keyalg RSA -keysize 3072 -validity 10000 -storepass:file $passwordFile -keypass:file $passwordFile -dname 'CN=STRIDE Personal, OU=Private, O=Personal App, C=DE'
 if ($LASTEXITCODE -ne 0) { throw 'Signing key creation failed.' }
}
$apk = Join-Path $build 'STRIDE-Android.apk'
& (Join-Path $taskJdk 'bin/java.exe') -jar (Join-Path $buildTools 'lib/apksigner.jar') sign --ks $keystore --ks-key-alias stride --ks-pass "file:$passwordFile" --out $apk (Join-Path $build 'aligned.apk')
if ($LASTEXITCODE -ne 0) { throw 'APK signing failed.' }
& (Join-Path $taskJdk 'bin/java.exe') -jar (Join-Path $buildTools 'lib/apksigner.jar') verify --verbose $apk
if ($LASTEXITCODE -ne 0) { throw 'APK signature verification failed.' }
& (Join-Path $buildTools 'aapt2.exe') dump badging $apk
Write-Output "APK built and verified: $apk"
