param([string]$SourcePath)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$rootDir = Split-Path -Parent $PSScriptRoot
if (-not $SourcePath) { $SourcePath = Join-Path $rootDir 'assets/logo-web-1.png' }
$assetsDir = Join-Path $rootDir 'assets'
$toolsDir = Join-Path $rootDir 'tools'
New-Item -ItemType Directory -Force -Path $assetsDir, $toolsDir | Out-Null

$image = [System.Drawing.Image]::FromFile($SourcePath)
$frames = @{}
try {
    foreach ($size in @(16, 20, 24, 32, 40, 48, 64, 96, 128, 256, 512, 1024)) {
        # Supersampling keeps the rounded alpha edge smooth at taskbar sizes.
        $renderSize = $size * 2
        $bitmap = New-Object System.Drawing.Bitmap($renderSize, $renderSize, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
        $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
        $outline = New-Object System.Drawing.Drawing2D.GraphicsPath
        $small = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
        $downsample = [System.Drawing.Graphics]::FromImage($small)
        $stream = New-Object System.IO.MemoryStream
        try {
            $graphics.Clear([System.Drawing.Color]::Transparent)
            $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
            $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
            $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
            $diameter = [single]($renderSize * 0.44)
            $edge = [single]($renderSize - $diameter)
            $outline.AddArc(0, 0, $diameter, $diameter, 180, 90)
            $outline.AddArc($edge, 0, $diameter, $diameter, 270, 90)
            $outline.AddArc($edge, $edge, $diameter, $diameter, 0, 90)
            $outline.AddArc(0, $edge, $diameter, $diameter, 90, 90)
            $outline.CloseFigure()
            $graphics.SetClip($outline)
            $graphics.Clear($image.GetPixel(0, 0))
            $scale = [Math]::Min($renderSize / $image.Width, $renderSize / $image.Height)
            $width = [single]($image.Width * $scale)
            $height = [single]($image.Height * $scale)
            $bounds = New-Object System.Drawing.RectangleF(([single]($renderSize - $width) / 2), ([single]($renderSize - $height) / 2), $width, $height)
            $graphics.DrawImage($image, $bounds)
            $downsample.Clear([System.Drawing.Color]::Transparent)
            $downsample.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
            $downsample.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
            $downsample.DrawImage($bitmap, 0, 0, $size, $size)
            $small.Save($stream, [System.Drawing.Imaging.ImageFormat]::Png)
            $frames[$size] = $stream.ToArray()
        } finally {
            $stream.Dispose()
            $downsample.Dispose()
            $small.Dispose()
            $outline.Dispose()
            $graphics.Dispose()
            $bitmap.Dispose()
        }
    }
} finally { $image.Dispose() }
[System.IO.File]::WriteAllBytes((Join-Path $assetsDir 'icon.png'), $frames[1024])
$rendererAssets = Join-Path $rootDir 'src/assets'
New-Item -ItemType Directory -Force -Path $rendererAssets | Out-Null
[System.IO.File]::WriteAllBytes((Join-Path $rendererAssets 'brand.png'), $frames[1024])

$icoPath = Join-Path $assetsDir 'icon.ico'
$writer = New-Object System.IO.BinaryWriter([System.IO.File]::Create($icoPath))
try {
    $sizes = @(16, 20, 24, 32, 40, 48, 64, 96, 128, 256)
    $writer.Write([uint16]0)
    $writer.Write([uint16]1)
    $writer.Write([uint16]$sizes.Count)
    $offset = 6 + $sizes.Count * 16
    foreach ($size in $sizes) {
        $dimension = if ($size -eq 256) { 0 } else { $size }
        $writer.Write([byte]$dimension)
        $writer.Write([byte]$dimension)
        $writer.Write([byte]0)
        $writer.Write([byte]0)
        $writer.Write([uint16]1)
        $writer.Write([uint16]32)
        $writer.Write([uint32]$frames[$size].Length)
        $writer.Write([uint32]$offset)
        $offset += $frames[$size].Length
    }
    foreach ($size in $sizes) { $writer.Write([byte[]]$frames[$size]) }
} finally { $writer.Dispose() }
Copy-Item -LiteralPath $icoPath -Destination (Join-Path $toolsDir 'logo.ico') -Force

# ICNS uses big-endian chunk lengths and PNG frames on modern macOS.
function Write-BigEndian($writer, [uint32]$value) {
    $bytes = [BitConverter]::GetBytes($value)
    if ([BitConverter]::IsLittleEndian) { [Array]::Reverse($bytes) }
    $writer.Write($bytes)
}
$types = [ordered]@{ icp4 = 16; icp5 = 32; icp6 = 64; ic07 = 128; ic08 = 256; ic09 = 512; ic10 = 1024 }
$length = 8
foreach ($size in $types.Values) { $length += 8 + $frames[$size].Length }
$icnsPath = Join-Path $assetsDir 'icon.icns'
$writer = New-Object System.IO.BinaryWriter([System.IO.File]::Create($icnsPath))
try {
    $writer.Write([Text.Encoding]::ASCII.GetBytes('icns'))
    Write-BigEndian $writer $length
    foreach ($entry in $types.GetEnumerator()) {
        $writer.Write([Text.Encoding]::ASCII.GetBytes($entry.Key))
        Write-BigEndian $writer (8 + $frames[$entry.Value].Length)
        $writer.Write([byte[]]$frames[$entry.Value])
    }
} finally { $writer.Dispose() }
Copy-Item -LiteralPath $icnsPath -Destination (Join-Path $assetsDir 'chrome.icns') -Force
Write-Output 'Updated assets/icon.png, assets/icon.ico, tools/logo.ico, assets/icon.icns and assets/chrome.icns.'
