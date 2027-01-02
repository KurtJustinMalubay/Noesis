$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$iconsDir = Join-Path $repoRoot "src-tauri\icons"
$androidResDir = Join-Path $repoRoot "src-tauri\gen\android\app\src\main\res"

function New-Color([string]$hex, [int]$alpha = 255) {
  $h = $hex.TrimStart("#")
  return [System.Drawing.Color]::FromArgb(
    $alpha,
    [Convert]::ToInt32($h.Substring(0, 2), 16),
    [Convert]::ToInt32($h.Substring(2, 2), 16),
    [Convert]::ToInt32($h.Substring(4, 2), 16)
  )
}

function Add-RoundedRectPath([System.Drawing.Drawing2D.GraphicsPath]$path, [float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
  $d = $r * 2.0
  $path.AddArc($x, $y, $d, $d, 180, 90)
  $path.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $path.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $path.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $path.CloseFigure()
}

# Render exact Noesis vector geometry at 4x supersample and 4x4 box-downsample (zero ringing)
function Render-NoesisBitmap(
  [int]$targetSize,
  [ValidateSet("squircle", "fullbleed", "round", "nobg")]
  [string]$mode,
  [float]$markScale = 1.0,
  [bool]$opaque24bpp = $false
) {
  $ss = 4
  $hiSize = $targetSize * $ss
  $hi = New-Object System.Drawing.Bitmap $hiSize, $hiSize, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($hi)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality

  $paper = New-Color "#F4EEE3"
  $pine = New-Color "#1F5E53"
  $shadow = New-Color "#194C43" 128
  $amber = New-Color "#D97724"
  $teal = New-Color "#2E8876"

  $scale = [float]($hiSize / 1000.0)

  if ($mode -eq "fullbleed") {
    $g.Clear($paper)
  } else {
    $g.Clear([System.Drawing.Color]::Transparent)
  }

  $g.ScaleTransform($scale, $scale)

  # Background shape
  if ($mode -eq "squircle") {
    $bgPath = New-Object System.Drawing.Drawing2D.GraphicsPath
    Add-RoundedRectPath $bgPath 0 0 1000 1000 220
    $bPaper = New-Object System.Drawing.SolidBrush($paper)
    $g.FillPath($bPaper, $bgPath)
    $bPaper.Dispose(); $bgPath.Dispose()
  } elseif ($mode -eq "round") {
    $bPaper = New-Object System.Drawing.SolidBrush($paper)
    $g.FillEllipse($bPaper, 0, 0, 1000, 1000)
    $bPaper.Dispose()
  }

  # Optional optical scale around center (500, 500)
  if ([Math]::Abs($markScale - 1.0) -gt 0.001) {
    $g.TranslateTransform(500, 500)
    $g.ScaleTransform($markScale, $markScale)
    $g.TranslateTransform(-500, -500)
  }

  $bPine = New-Object System.Drawing.SolidBrush($pine)
  $bShadow = New-Object System.Drawing.SolidBrush($shadow)
  $bAmber = New-Object System.Drawing.SolidBrush($amber)
  $bTeal = New-Object System.Drawing.SolidBrush($teal)

  # 1. Left Leg (rounded bottom-left corner r=80)
  $leftLeg = New-Object System.Drawing.Drawing2D.GraphicsPath
  $leftLeg.AddLine(199, 199, 199, 721)
  $leftLeg.AddArc(199, 641, 160, 160, 180, -90)
  $leftLeg.AddLine(279, 801, 353, 801)
  $leftLeg.AddLine(353, 801, 353, 403)
  $leftLeg.CloseFigure()
  $g.FillPath($bPine, $leftLeg)

  # 2. Left Shadow (clipped inside Left Leg)
  $prevClip = $g.Clip
  $g.SetClip($leftLeg, [System.Drawing.Drawing2D.CombineMode]::Intersect)
  $leftShadow = New-Object System.Drawing.Drawing2D.GraphicsPath
  $leftShadow.AddPolygon(@(
    (New-Object System.Drawing.PointF 199, 199),
    (New-Object System.Drawing.PointF 353, 462),
    (New-Object System.Drawing.PointF 353, 401)
  ))
  $g.FillPath($bShadow, $leftShadow)
  $g.Clip = $prevClip
  $leftShadow.Dispose(); $leftLeg.Dispose()

  # 3. Right Leg (clean lower stem only, no redundant path under amber ribbon)
  $rightLeg = New-Object System.Drawing.Drawing2D.GraphicsPath
  $rightLeg.AddPolygon(@(
    (New-Object System.Drawing.PointF 647, 375),
    (New-Object System.Drawing.PointF 724, 298),
    (New-Object System.Drawing.PointF 801, 374.013),
    (New-Object System.Drawing.PointF 801, 801),
    (New-Object System.Drawing.PointF 647, 597)
  ))
  $g.FillPath($bPine, $rightLeg)
  $rightLeg.Dispose()

  # 4. Right Shadow
  $rightShadow = New-Object System.Drawing.Drawing2D.GraphicsPath
  $rightShadow.AddPolygon(@(
    (New-Object System.Drawing.PointF 801, 801),
    (New-Object System.Drawing.PointF 647, 538),
    (New-Object System.Drawing.PointF 647, 596)
  ))
  $g.FillPath($bShadow, $rightShadow)
  $rightShadow.Dispose()

  # 5. Amber Ribbon Bookmark
  $ribbon = New-Object System.Drawing.Drawing2D.GraphicsPath
  $ribbon.AddPolygon(@(
    (New-Object System.Drawing.PointF 647, 199),
    (New-Object System.Drawing.PointF 801, 199),
    (New-Object System.Drawing.PointF 801, 355),
    (New-Object System.Drawing.PointF 724, 278),
    (New-Object System.Drawing.PointF 647, 355)
  ))
  $g.FillPath($bAmber, $ribbon)
  $ribbon.Dispose()

  # 6. Diagonal Ribbon
  $diag = New-Object System.Drawing.Drawing2D.GraphicsPath
  $diag.AddPolygon(@(
    (New-Object System.Drawing.PointF 199, 199),
    (New-Object System.Drawing.PointF 351, 199),
    (New-Object System.Drawing.PointF 801, 801),
    (New-Object System.Drawing.PointF 649, 801)
  ))
  $g.FillPath($bTeal, $diag)
  $diag.Dispose()

  $bPine.Dispose(); $bShadow.Dispose(); $bAmber.Dispose(); $bTeal.Dispose()
  $g.Dispose()

  # Exact 4x4 box-filter downsample (zero ringing halos)
  $rectHi = New-Object System.Drawing.Rectangle 0, 0, $hiSize, $hiSize
  $dataHi = $hi.LockBits($rectHi, [System.Drawing.Imaging.ImageLockMode]::ReadOnly, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $bytesHi = New-Object byte[] ($hiSize * $hiSize * 4)
  [System.Runtime.InteropServices.Marshal]::Copy($dataHi.Scan0, $bytesHi, 0, $bytesHi.Length)
  $hi.UnlockBits($dataHi)
  $hi.Dispose()

  $outFormat = if ($opaque24bpp) { [System.Drawing.Imaging.PixelFormat]::Format24bppRgb } else { [System.Drawing.Imaging.PixelFormat]::Format32bppArgb }
  $dst = New-Object System.Drawing.Bitmap $targetSize, $targetSize, $outFormat
  $strideBytes = if ($opaque24bpp) { 3 } else { 4 }
  $rectDst = New-Object System.Drawing.Rectangle 0, 0, $targetSize, $targetSize
  $dataDst = $dst.LockBits($rectDst, [System.Drawing.Imaging.ImageLockMode]::WriteOnly, $outFormat)
  $dstStride = $dataDst.Stride
  $bytesDst = New-Object byte[] ($dstStride * $targetSize)

  $invCount = 1.0 / ($ss * $ss)
  for ($dy = 0; $dy -lt $targetSize; $dy++) {
    $dRowOff = $dy * $dstStride
    for ($dx = 0; $dx -lt $targetSize; $dx++) {
      $sumA = 0.0; $sumR = 0.0; $sumG = 0.0; $sumB = 0.0
      $syBase = $dy * $ss
      $sxBase = $dx * $ss
      for ($oy = 0; $oy -lt $ss; $oy++) {
        $sRowOff = ($syBase + $oy) * $hiSize * 4
        for ($ox = 0; $ox -lt $ss; $ox++) {
          $idx = $sRowOff + ($sxBase + $ox) * 4
          $b = $bytesHi[$idx]; $gr = $bytesHi[$idx+1]; $r = $bytesHi[$idx+2]; $a = $bytesHi[$idx+3]
          $aw = $a / 255.0
          $sumB += $b * $aw
          $sumG += $gr * $aw
          $sumR += $r * $aw
          $sumA += $a
        }
      }
      $outA = $sumA * $invCount
      $dIdx = $dRowOff + $dx * $strideBytes
      if ($opaque24bpp) {
        $norm = if ($sumA -gt 0.001) { $sumA / 255.0 } else { 1.0 }
        $bytesDst[$dIdx]   = [byte][Math]::Min(255, [Math]::Max(0, [Math]::Round($sumB / $norm)))
        $bytesDst[$dIdx+1] = [byte][Math]::Min(255, [Math]::Max(0, [Math]::Round($sumG / $norm)))
        $bytesDst[$dIdx+2] = [byte][Math]::Min(255, [Math]::Max(0, [Math]::Round($sumR / $norm)))
      } elseif ($outA -gt 0.5) {
        $norm = $sumA / 255.0
        $bytesDst[$dIdx]   = [byte][Math]::Min(255, [Math]::Max(0, [Math]::Round($sumB / $norm)))
        $bytesDst[$dIdx+1] = [byte][Math]::Min(255, [Math]::Max(0, [Math]::Round($sumG / $norm)))
        $bytesDst[$dIdx+2] = [byte][Math]::Min(255, [Math]::Max(0, [Math]::Round($sumR / $norm)))
        $bytesDst[$dIdx+3] = [byte][Math]::Min(255, [Math]::Max(0, [Math]::Round($outA)))
      }
    }
  }

  [System.Runtime.InteropServices.Marshal]::Copy($bytesDst, 0, $dataDst.Scan0, $bytesDst.Length)
  $dst.UnlockBits($dataDst)
  return $dst
}

# 1. Master 1024x1024 icons + tauri icon for .icns / Android XML sync
$masterDesktop = Render-NoesisBitmap 1024 "squircle" 1.0 $false
$masterDesktop.Save((Join-Path $iconsDir "icon.png"), [System.Drawing.Imaging.ImageFormat]::Png)
$masterDesktop.Dispose()

$masterAndroidFg = Render-NoesisBitmap 1024 "nobg" 1.0 $false
$masterAndroidFg.Save((Join-Path $iconsDir "android-foreground.png"), [System.Drawing.Imaging.ImageFormat]::Png)
$masterAndroidFg.Dispose()

& npx tauri icon (Join-Path $iconsDir "android-icon.json")
if ($LASTEXITCODE -ne 0) { throw "tauri icon failed with exit code $LASTEXITCODE" }
Remove-Item -Recurse -Force (Join-Path $iconsDir "ios") -ErrorAction SilentlyContinue

# Restore full 1024x1024 master icon.png (tauri icon shrinks it to 512)
$masterDesktop2 = Render-NoesisBitmap 1024 "squircle" 1.0 $false
$masterDesktop2.Save((Join-Path $iconsDir "icon.png"), [System.Drawing.Imaging.ImageFormat]::Png)
$masterDesktop2.Dispose()

# 2. Desktop & Windows MSIX PNGs (zero-ringing direct vector render)
$desktopPngs = @{
  "32x32.png" = 32
  "64x64.png" = 64
  "128x128.png" = 128
  "128x128@2x.png" = 256
  "StoreLogo.png" = 50
  "Square30x30Logo.png" = 30
  "Square44x44Logo.png" = 44
  "Square71x71Logo.png" = 71
  "Square89x89Logo.png" = 89
  "Square107x107Logo.png" = 107
  "Square142x142Logo.png" = 142
  "Square150x150Logo.png" = 150
  "Square284x284Logo.png" = 284
  "Square310x310Logo.png" = 310
}
foreach ($k in $desktopPngs.Keys) {
  $sz = $desktopPngs[$k]
  # Subtle optical boost (+10%) only at tiny <=36px taskbar sizes so N stays crisp
  $mScale = if ($sz -le 36) { 1.10 } else { 1.0 }
  $bmp = Render-NoesisBitmap $sz "squircle" $mScale $false
  $bmp.Save((Join-Path $iconsDir $k), [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
}

# 3. 11-frame DPI-exact Windows icon.ico
$icoSizes = @(16, 20, 24, 30, 32, 36, 40, 48, 64, 128, 256)
$frames = @()
foreach ($sz in $icoSizes) {
  $mScale = if ($sz -le 36) { 1.10 } else { 1.0 }
  $bmp = Render-NoesisBitmap $sz "squircle" $mScale $false
  $ms = New-Object System.IO.MemoryStream
  $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
  $frames += ,@{ Size = $sz; Data = $ms.ToArray() }
  $ms.Dispose(); $bmp.Dispose()
}
$icoPath = Join-Path $iconsDir "icon.ico"
$fs = [System.IO.File]::Create($icoPath)
$bw = New-Object System.IO.BinaryWriter($fs)
$bw.Write([uint16]0); $bw.Write([uint16]1); $bw.Write([uint16]$frames.Count)
$offset = 6 + 16 * $frames.Count
foreach ($f in $frames) {
  $dim = if ($f.Size -eq 256) { [byte]0 } else { [byte]$f.Size }
  $bw.Write($dim); $bw.Write($dim); $bw.Write([byte]0); $bw.Write([byte]0)
  $bw.Write([uint16]1); $bw.Write([uint16]32)
  $bw.Write([uint32]$f.Data.Length); $bw.Write([uint32]$offset)
  $offset += $f.Data.Length
}
foreach ($f in $frames) { $bw.Write($f.Data) }
$bw.Dispose(); $fs.Dispose()

# 4. Android mipmap icons (zero-ringing adaptive foreground + clean square & round legacy)
$androidSizes = @{
  "mipmap-mdpi"    = @{ legacy = 48;  fg = 108 }
  "mipmap-hdpi"    = @{ legacy = 72;  fg = 162 }
  "mipmap-xhdpi"   = @{ legacy = 96;  fg = 216 }
  "mipmap-xxhdpi"  = @{ legacy = 144; fg = 324 }
  "mipmap-xxxhdpi" = @{ legacy = 192; fg = 432 }
}
foreach ($d in $androidSizes.Keys) {
  $dirPath = Join-Path $androidResDir $d
  $legSz = $androidSizes[$d].legacy
  $fgSz = $androidSizes[$d].fg

  $bFg = Render-NoesisBitmap $fgSz "nobg" 1.0 $false
  $bFg.Save((Join-Path $dirPath "ic_launcher_foreground.png"), [System.Drawing.Imaging.ImageFormat]::Png)
  $bFg.Dispose()

  $bSq = Render-NoesisBitmap $legSz "squircle" 1.0 $false
  $bSq.Save((Join-Path $dirPath "ic_launcher.png"), [System.Drawing.Imaging.ImageFormat]::Png)
  $bSq.Dispose()

  $bRd = Render-NoesisBitmap $legSz "round" 1.0 $false
  $bRd.Save((Join-Path $dirPath "ic_launcher_round.png"), [System.Drawing.Imaging.ImageFormat]::Png)
  $bRd.Dispose()
}

# 5. Google Play Store 512x512 opaque PNG (zero transparency)
$play = Render-NoesisBitmap 512 "fullbleed" 1.0 $true
$play.Save((Join-Path $iconsDir "play-store-512.png"), [System.Drawing.Imaging.ImageFormat]::Png)
$play.Dispose()

Write-Output "All Noesis icons synced cleanly."
