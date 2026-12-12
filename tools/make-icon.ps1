Add-Type -AssemblyName System.Drawing

$outDir = Join-Path $PSScriptRoot "..\public\assets"
$sizes = @(16, 32, 48, 64, 128, 256)

function New-RoundedPath([float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $r * 2
  $path.AddArc($x, $y, $d, $d, 180, 90)
  $path.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $path.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $path.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $path.CloseFigure()
  return $path
}

foreach ($size in $sizes) {
  $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.Clear([System.Drawing.Color]::Transparent)

  $bg = New-RoundedPath 0 0 $size $size ($size * 0.22)
  $bgBrush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#263A46"))
  $g.FillPath($bgBrush, $bg)

  $margin = $size * 0.15
  $gap = $size * 0.055
  $tile = ($size - ($margin * 2) - $gap) / 2
  $radius = [Math]::Max(1.2, $size * 0.035)

  $tiles = @(
    @{ x = $margin; y = $margin; color = "#8FB3C8" },
    @{ x = $margin + $tile + $gap; y = $margin; color = "#DCE8EF" },
    @{ x = $margin; y = $margin + $tile + $gap; color = "#5B7F95" },
    @{ x = $margin + $tile + $gap; y = $margin + $tile + $gap; color = "#F4F8FA" }
  )

  foreach ($tileDef in $tiles) {
    $p = New-RoundedPath $tileDef.x $tileDef.y $tile $tile $radius
    $brush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml($tileDef.color))
    $g.FillPath($brush, $p)
    $brush.Dispose()
    $p.Dispose()
  }

  $file = Join-Path $outDir ("icon-{0}.png" -f $size)
  $bmp.Save($file, [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose()
  $bmp.Dispose()
  $bg.Dispose()
  $bgBrush.Dispose()
}
