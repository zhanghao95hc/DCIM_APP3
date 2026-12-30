$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
function Get-DcimStreamHash([IO.Stream]$Stream){
    $hash=[Security.Cryptography.SHA256]::Create()
    try {return [BitConverter]::ToString($hash.ComputeHash($Stream)).Replace('-','')} finally {$hash.Dispose()}
}
function Get-DcimSourceHash([string]$Path){
    $file=[IO.File]::OpenRead($Path)
    try {return Get-DcimStreamHash $file} finally {$file.Dispose()}
}
$root=(Get-Item -LiteralPath (Join-Path $PSScriptRoot '..')).FullName
Set-Location -LiteralPath $root
$prefix='DCIM-Crossover'
$base=Join-Path $root 'release'
$stem=$prefix+'-1.0-Windows-x64'

$output=Join-Path $base ($stem+'.zip')
$temp=Join-Path (Join-Path $root '.cache') ($stem+'.'+[guid]::NewGuid().ToString('N')+'.tmp')
$inputs=@('README.md','临界点.cmd','只读恢复.cmd','拍数复算.cmd','compare.py','examples.csv','public/manual.html','public/notices.txt','release/临界点-DCIM-Lab.exe')


# The manifest is explicit. Never include the release tree or a local data folder wholesale.
$archive=[IO.Compression.ZipFile]::Open($temp,[IO.Compression.ZipArchiveMode]::Create)
try{
    foreach($src in $inputs){
        $source=Get-Item -LiteralPath (Join-Path $root $src)
        if($source.Attributes -band [IO.FileAttributes]::ReparsePoint){throw "Unexpected link $src"}
        $level=[IO.Compression.CompressionLevel]::Optimal
        if($source.Length -gt 100MB){$level=[IO.Compression.CompressionLevel]::NoCompression}
        [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,$source.FullName,($prefix+'/'+$src),$level)
    }
}finally{$archive.Dispose()}
$zip=[IO.Compression.ZipFile]::OpenRead($temp)
try{
    if($zip.Entries.Count -ne $inputs.Count){throw 'Unexpected archive file count'}
    foreach($src in $inputs){
        $entry=$zip.GetEntry($prefix+'/'+$src)
        $info=Get-Item -LiteralPath (Join-Path $root $src)
        if(!$entry -or $entry.Length -ne $info.Length -or !$info.Length){throw "Archive length mismatch $src"}
        $stream=$entry.Open()
        try{$actual=(Get-DcimStreamHash $stream)}finally{$stream.Dispose()}
        if($actual -ne (Get-DcimSourceHash $info.FullName)){throw "Archive hash mismatch $src"}
    }
}finally{$zip.Dispose()}
if(Test-Path -LiteralPath $output){[IO.File]::Replace($temp,$output,[System.Management.Automation.Language.NullString]::Value)}else{[IO.File]::Move($temp,$output)}
$digest=(Get-DcimSourceHash $output).ToLowerInvariant()
$summary=$digest+'  '+[IO.Path]::GetFileName($output)
[IO.File]::WriteAllText($output+'.sha256',$summary+[Environment]::NewLine,[Text.Encoding]::ASCII)
Write-Output "Verified $($inputs.Count) packaged files"
Write-Output $summary
