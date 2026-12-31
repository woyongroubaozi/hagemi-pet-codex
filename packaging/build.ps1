# PowerShell 7 on Windows x64. Use a fresh output directory for each build.
param([Parameter(Mandatory)][string]$Tools,[Parameter(Mandatory)][string]$Output)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot
$Tools=(Resolve-Path $Tools).Path
$out=(New-Item -ItemType Directory -Path $Output).FullName
$stage=(New-Item -ItemType Directory "$out\payload").FullName
$node=(Get-Command node.exe).Source
function Confirm-ReleaseFile($path,$expected){
 if((Get-FileHash -LiteralPath $path).Hash -ne $expected){throw "Checksum mismatch: $path"}
}
Confirm-ReleaseFile $node '5c976096e04e5c2c1f091938926234cc9fbebfe9787ddd149351b3b0ecc707b5'
Confirm-ReleaseFile "$Tools/electron.zip" '0aa6bf239dec143cff672ff7e86ff8c1d4ff27b6539f604758d0607403905290'
Confirm-ReleaseFile "$Tools/LICENSE" '5888DBB9A1D2B18F2C3E6C5F6AF1B39DE658372B402A0577B002777F14C62ACE'
Copy-Item $node "$stage/node.exe"
Copy-Item "$Tools/LICENSE" "$stage/LICENSE-node.txt"
foreach($item in 'assets','desktop','sidecars','LICENSE','NOTICE.md','README.md','CHANGELOG.md'){
 Copy-Item -LiteralPath "$root/$item" -Destination $stage -Recurse
}
New-Item "$stage/packaging" -ItemType Directory|Out-Null
Copy-Item "$PSScriptRoot/hooks.mjs" "$stage/packaging"
foreach($app in 'Launcher','StartTogether','HagemiFollow'){
 $exe=if($app -eq 'Launcher'){'HagemiCodex'}else{$app}
 & "$env:windir/Microsoft.NET/Framework64/v4.0.30319/csc.exe" /nologo /target:winexe /codepage:65001 /optimize+ /reference:System.Management.dll "/win32icon:$stage\assets\Hagemi.ico" "/out:$stage\${exe}.exe" "$root\${app}.cs"
 if($LASTEXITCODE){throw 'Compilation failed'}
}
[IO.Compression.ZipFile]::ExtractToDirectory("$Tools/electron.zip","$stage/runtime/electron-v45.6.2-win32-x64")
$manifest="$out\remove.nsh"
Get-ChildItem $stage -Recurse -File |ForEach-Object {'Delete "$INSTDIR\'+[IO.Path]::GetRelativePath($stage,$_.FullName)+'"'} |Set-Content $manifest -Encoding utf8BOM
Get-ChildItem $stage -Recurse -Directory |Sort-Object FullName -Descending|ForEach-Object {'RMDir "$INSTDIR\'+[IO.Path]::GetRelativePath($stage,$_.FullName)+'"'}|Add-Content $manifest
$setup="$out\HagemiCodex-Setup-1.0.0-x64.exe"
& "$Tools/nsis/Bin/makensis.exe" /V2 /INPUTCHARSET UTF8 "/DSTAGE=$stage" "/DOUT=$setup" "/DMANIFEST=$manifest" "$PSScriptRoot\setup.nsi"
if($LASTEXITCODE){throw 'Setup failed'}
New-Item "$stage/portable.flag" -ItemType File|Out-Null
$zip="$out\HagemiCodex-Portable-1.0.0-x64.zip"
[IO.Compression.ZipFile]::CreateFromDirectory($stage,$zip)
Get-FileHash $setup,$zip | ForEach-Object {$_.Hash.ToLowerInvariant()+'  '+[IO.Path]::GetFileName($_.Path)}|Set-Content "$out\SHA256SUMS.txt" -Encoding ascii

