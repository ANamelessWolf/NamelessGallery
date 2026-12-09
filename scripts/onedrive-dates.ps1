# Reads the "Date taken" Windows shows for each photo of a folder (and its
# subfolders). For OneDrive files without a date inside, that value comes from
# OneDrive's cloud metadata, which the server (Linux, in Docker) cannot see.
# Read-only. Writes JSON [{ path, local, offset }] to -Out.
# Used by scripts/onedrive-dates.mjs.
param(
  [Parameter(Mandatory = $true)][string]$Folder,
  [Parameter(Mandatory = $true)][string]$Out
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
[Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime] | Out-Null
[Windows.Storage.FileProperties.ImageProperties, Windows.Storage, ContentType = WindowsRuntime] | Out-Null
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() |
  Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } |
  Select-Object -First 1
function Wait-Op($op, [type]$type) {
  $task = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
  $task.Wait() | Out-Null
  $task.Result
}

$extensions = @('.jpg', '.jpeg', '.png', '.heic', '.heif', '.webp', '.tif', '.tiff', '.gif', '.bmp')
$result = New-Object System.Collections.Generic.List[object]
$files = Get-ChildItem -LiteralPath $Folder -Recurse -File | Where-Object { $extensions -contains $_.Extension.ToLower() }
foreach ($file in $files) {
  try {
    $storage = Wait-Op ([Windows.Storage.StorageFile]::GetFileFromPathAsync($file.FullName)) ([Windows.Storage.StorageFile])
    $props = Wait-Op ($storage.Properties.GetImagePropertiesAsync()) ([Windows.Storage.FileProperties.ImageProperties])
    $taken = $props.DateTaken
    # No date: Windows answers with a year like 1601.
    if ($null -eq $taken -or $taken.Year -lt 1971) { continue }
    $offset = $taken.Offset
    $sign = if ($offset -lt [TimeSpan]::Zero) { '-' } else { '+' }
    $offsetText = $sign + $offset.Duration().ToString('hh\:mm')
    $localText = $taken.DateTime.ToString('yyyy-MM-ddTHH:mm:ss', [Globalization.CultureInfo]::InvariantCulture)
    $result.Add([pscustomobject]@{ path = $file.FullName; local = $localText; offset = $offsetText })
  } catch {
    [Console]::Error.WriteLine("$($file.FullName): $($_.Exception.Message)")
  }
}
$json = ConvertTo-Json -InputObject @($result.ToArray()) -Depth 3
[IO.File]::WriteAllText($Out, $json, (New-Object Text.UTF8Encoding $false))
[Console]::Error.WriteLine("$($result.Count) of $(@($files).Count) photos have a date taken")
