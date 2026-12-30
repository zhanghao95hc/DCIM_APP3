$ErrorActionPreference = 'Stop'
$root = (Get-Item -LiteralPath (Join-Path $PSScriptRoot '..')).FullName
Set-Location -LiteralPath $root
if (-not (Test-Path -LiteralPath 'dist\index.html')) { throw 'Run npm run build first.' }
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$cache = Join-Path $root '.cache'
$release = Join-Path $root 'release'
$null = New-Item -Path $cache,$release -ItemType Directory -Force
function Get-DcimFileDigest([string]$Path) {
    $handle=[IO.File]::OpenRead($Path)
    $hash=[Security.Cryptography.SHA256]::Create()
    try{return ([BitConverter]::ToString($hash.ComputeHash($handle))).Replace('-','')}finally{$hash.Dispose();$handle.Dispose()}
}
$version = '1.0.4402.50'
$name="microsoft.web.webview2.$version.nupkg"
$package=Join-Path $cache $name
if (-not (Test-Path -LiteralPath $package)) {
    $download=$package+'.'+[guid]::NewGuid().ToString('N')+'.download'
    $url="https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/$name"
    & curl.exe --fail --silent --show-error --location --retry 3 --proto '=https' --proto-redir '=https' -o $download $url
    if($LASTEXITCODE -ne 0 -or (Get-DcimFileDigest $download) -ne 'CE932A5FC2E49A050839434EEC3D31F8FF0B7CB8E2FFCC79CB541B256F4B1F2B') {throw 'Cannot retrieve verified WebView2 SDK'}
    Move-Item -LiteralPath $download -Destination $package
}
if ((Get-DcimFileDigest $package) -ne 'CE932A5FC2E49A050839434EEC3D31F8FF0B7CB8E2FFCC79CB541B256F4B1F2B') {throw 'WebView2 SDK hash mismatch.'}
$stage = Join-Path $cache ('build-' + [Guid]::NewGuid().ToString('N'))
$payload = Join-Path $stage 'content'
$web = Join-Path $payload 'web'
$null = New-Item -Path $web -ItemType Directory -Force
$archive=[IO.Compression.ZipFile]::OpenRead($package)
try {
    foreach($rel in @('lib/net462/Microsoft.Web.WebView2.Core.dll','lib/net462/Microsoft.Web.WebView2.WinForms.dll','runtimes/win-x64/native/WebView2Loader.dll')) {
        $entry=$archive.GetEntry($rel)
        [IO.Compression.ZipFileExtensions]::ExtractToFile($entry,(Join-Path $payload $entry.Name))
    }
} finally {$archive.Dispose()}
$assets=Join-Path $web 'assets'
$samples=Join-Path $web 'samples'
$null=New-Item -ItemType Directory -Path $assets,$samples
foreach($item in 'manual.html','index.html','mark.svg','replay.py','notices.txt') {
    Copy-Item -LiteralPath (Join-Path 'dist' $item) -Destination $web
}
foreach($item in 'pairs.csv','setup-B.rpt','rtl-B.vcd','bitcell-demo.json','layers.csv','rtl-int4-demo.csv') {
    Copy-Item -LiteralPath (Join-Path 'dist\samples' $item) -Destination $samples
}
foreach($asset in Get-ChildItem -LiteralPath 'dist\assets' -File) {
    if($asset.Name -notmatch '^[\w.-]+-[\w-]{8}\.(css|js|mjs)$'){throw 'Unexpected asset'}
    Copy-Item -LiteralPath $asset.FullName -Destination $assets
}
$zip=Join-Path $stage 'content.zip'
[System.IO.Compression.ZipFile]::CreateFromDirectory($payload,$zip,[System.IO.Compression.CompressionLevel]::Optimal,$false)
$icon=Join-Path $stage 'dcim.ico'
$parts=@()
foreach($size in 16,24,32,48,64,128,256){
    $bitmap=New-Object Drawing.Bitmap $size,$size
    $g=[Drawing.Graphics]::FromImage($bitmap)
    $brush=New-Object Drawing.SolidBrush ([Drawing.Color]::FromArgb(16,21,26))
    $pen=New-Object Drawing.Pen ([Drawing.Color]::FromArgb(104,232,193)),4
    $stroke=New-Object Drawing.Drawing2D.GraphicsPath
    try{
        $g.SmoothingMode=[Drawing.Drawing2D.SmoothingMode]::AntiAlias
        $g.ScaleTransform($size/48.0,$size/48.0)
        $stroke.AddArc(0,0,18,18,180,90)
        $stroke.AddArc(30,0,18,18,270,90)
        $stroke.AddArc(30,30,18,18,0,90)
        $stroke.AddArc(0,30,18,18,90,90)
        $stroke.CloseFigure()
        $g.FillPath($brush,$stroke)
        [Drawing.PointF[]]$points = @([Drawing.PointF]::new(4,33),[Drawing.PointF]::new(16,33),[Drawing.PointF]::new(16,15),[Drawing.PointF]::new(32,15),[Drawing.PointF]::new(32,33),[Drawing.PointF]::new(44,33))
        $g.DrawLines($pen,$points)
        $ms=New-Object IO.MemoryStream
        $bitmap.Save($ms,[Drawing.Imaging.ImageFormat]::Png)
        $parts+=@(@{Size=$size;Data=$ms.ToArray()})
        $ms.Dispose()
    }finally{$stroke.Dispose();$pen.Dispose();$brush.Dispose();$g.Dispose();$bitmap.Dispose()}
}
$writer=New-Object IO.BinaryWriter ([IO.File]::Create($icon))
try{
    $writer.Write([uint16]0)
    $writer.Write([uint16]1)
    $writer.Write([uint16]$parts.Count)
    $pos=6+16*$parts.Count
    foreach($p in $parts){
        $writer.Write([byte]($p.Size%256));$writer.Write([byte]($p.Size%256))
        $writer.Write([uint16]0);$writer.Write([uint16]1);$writer.Write([uint16]32)
        $writer.Write([uint32]$p.Data.Length);$writer.Write([uint32]$pos)
        $pos+=$p.Data.Length
    }
    foreach($p in $parts){$writer.Write([byte[]]$p.Data)}
}finally{$writer.Dispose()}
$compiler=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$exe=Join-Path $release '临界点-DCIM-Lab.exe'
$argsList=@('/nologo','/target:winexe','/platform:x64','/codepage:65001','/optimize+','/debug-','/warn:4',"/out:$exe","/win32icon:$icon",'/win32manifest:desktop\app.manifest',"/resource:$zip,payload.zip",'/reference:System.dll','/reference:System.Core.dll','/reference:System.Drawing.dll','/reference:System.Windows.Forms.dll','/reference:System.IO.Compression.dll',"/reference:$payload\Microsoft.Web.WebView2.Core.dll","/reference:$payload\Microsoft.Web.WebView2.WinForms.dll")
$argsList+=@(Get-ChildItem -LiteralPath 'desktop' -Filter '*.cs' -File | ForEach-Object {$_.FullName})
& $compiler @argsList
if ($LASTEXITCODE -ne 0) {throw 'Desktop compilation failed.'}
Get-Item -LiteralPath $exe | Select-Object FullName,Length
Get-DcimFileDigest $exe
$stagePath = (Resolve-Path -LiteralPath $stage).Path
$cachePath = (Resolve-Path -LiteralPath $cache).Path
if ([IO.Path]::GetDirectoryName($stagePath) -eq $cachePath -and [IO.Path]::GetFileName($stagePath) -match '^build-[0-9a-f]{32}$') {
    Remove-Item -LiteralPath $stagePath -Force -Recurse
}
