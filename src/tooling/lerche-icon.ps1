# Package the bird on an opaque white tile, keeping transparent corners.
param([string]$Source = "$PSScriptRoot\lerche-mark.png")
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$root = (Resolve-Path "$PSScriptRoot\..\..").Path
$icons = "$root\src\apps\desktop\src-tauri\icons"
$tmp = Join-Path ([IO.Path]::GetTempPath()) ("lerche-icons-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $tmp | Out-Null
$image = [Drawing.Image]::FromFile((Resolve-Path -LiteralPath $Source).Path)
try {
  $bitmap = [Drawing.Bitmap]::new(1024,1024,[Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [Drawing.Graphics]::FromImage($bitmap)
  $g.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.PixelOffsetMode = [Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.SmoothingMode = [Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $shape = [Drawing.Drawing2D.GraphicsPath]::new()
  $shape.AddArc(1,1,440,440,180,90)
  $shape.AddArc(583,1,440,440,270,90)
  $shape.AddArc(583,583,440,440,0,90)
  $shape.AddArc(1,583,440,440,90,90)
  $shape.CloseFigure()
  $g.FillPath([Drawing.Brushes]::White,$shape)
  # Only the central print belongs on the tile. Leave the rim white.
  $shape.Reset()
  $shape.AddPolygon([Drawing.Point[]]@(
    [Drawing.Point]::new(40,290), [Drawing.Point]::new(290,40),
    [Drawing.Point]::new(734,40), [Drawing.Point]::new(984,290),
    [Drawing.Point]::new(984,734), [Drawing.Point]::new(734,984),
    [Drawing.Point]::new(290,984), [Drawing.Point]::new(40,734)))
  $shape.CloseFigure()
  $g.SetClip($shape)
  $g.DrawImage($image,[Drawing.Rectangle]::new(16,22,992,992))
  $shape.Dispose()
  $g.Dispose()
  $bitmap.Save("$tmp\source.png",[Drawing.Imaging.ImageFormat]::Png)
  $bitmap.Dispose()
} finally { $image.Dispose() }
& "$root\src\apps\desktop\node_modules\.bin\tauri.cmd" icon "$tmp\source.png" -o "$tmp\pack"
if ($LASTEXITCODE -ne 0) { throw 'Tauri icon packaging failed.' }
foreach ($name in 'icon.png','icon.ico','icon.icns') {
  Copy-Item -LiteralPath "$tmp\pack\$name" -Destination $icons -Force
}
Copy-Item -LiteralPath "$tmp\pack\128x128.png" -Destination "$root\src\packages\app\src\assets\app-icon.png" -Force
Copy-Item -LiteralPath "$tmp\source.png" -Destination "$icons\lerche.png" -Force
