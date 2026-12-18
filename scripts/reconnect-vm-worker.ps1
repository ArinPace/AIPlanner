# Repair the existing guest without the Multipass daemon or re-enrollment.
param([switch]$Diagnose)
$ErrorActionPreference = 'Stop'
$vmName = 'planner-arin'
$admin = [Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())
if (!$admin.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'Open PowerShell as Administrator and run this again.' }
$vm = Get-VM -Name $vmName -ErrorAction Stop
if ($vm.State -in @('Off','Saved')) { Start-VM -Name $vmName -ErrorAction Stop | Out-Null }
$adapters = @(Get-VMNetworkAdapter -VMName $vmName)
$macs = @($adapters | ForEach-Object {$_.MacAddress.Replace('-','').Replace(':','').ToUpperInvariant()})
$addresses = @($adapters | ForEach-Object IPAddresses | Where-Object {$_ -match '^\d+\.\d+\.\d+\.\d+$'})
$addresses += @(Get-NetNeighbor -AddressFamily IPv4 | Where-Object {$macs -contains $_.LinkLayerAddress.Replace('-','').Replace(':','').ToUpperInvariant()} | ForEach-Object IPAddress)
$address = $null
foreach ($candidate in ($addresses | Select-Object -Unique)) {
  if (!(Test-NetConnection $candidate -Port 22 -InformationLevel Quiet -WarningAction SilentlyContinue)) { continue }
  if (@(Get-NetNeighbor -IPAddress $candidate -ErrorAction SilentlyContinue | Where-Object {$macs -contains $_.LinkLayerAddress.Replace('-','').Replace(':','').ToUpperInvariant()}).Count) { $address = $candidate; break }
}
if (!$address) { throw 'No reachable SSH address matches planner-arin. No guest files changed.' }
$roots = @('C:/ProgramData/Multipass','C:/Windows/System32/config/systemprofile/AppData/Roaming/Multipass')
$keys = @($roots | Where-Object {Test-Path -LiteralPath $_} | ForEach-Object {Get-ChildItem -LiteralPath $_ -Filter id_rsa -Recurse -File -ErrorAction SilentlyContinue})
if (!$keys.Count) { throw 'Existing VM SSH key not found. No credentials changed.' }
$stage = Join-Path $env:TEMP ('flow-reconnect-' + [guid]::NewGuid().ToString('N'))
try {
  New-Item -ItemType Directory -Path $stage | Out-Null
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent().User
  $acl = Get-Acl -LiteralPath $stage
  $acl.SetAccessRuleProtection($true,$false)
  $acl.SetOwner($identity)
  foreach ($sid in @($identity.Value,'S-1-5-18') | Select-Object -Unique) {
    $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new([Security.Principal.SecurityIdentifier]::new($sid),'FullControl','ContainerInherit,ObjectInherit','None','Allow'))
  }
  Set-Acl -LiteralPath $stage -AclObject $acl
  $keyPath = Join-Path $stage 'key'
  $ssh = Join-Path $env:WINDIR 'System32/OpenSSH/ssh.exe'
  $options = @('-F','NUL','-T','-n','-i',$keyPath,'-o','BatchMode=yes','-o','IdentitiesOnly=yes','-o','StrictHostKeyChecking=accept-new','-o',('UserKnownHostsFile='+(Join-Path $stage 'known_hosts')),'-o','ConnectTimeout=10','-o','ServerAliveInterval=5','-o','ServerAliveCountMax=2')
  $verified = $false
  foreach ($key in $keys) {
    [IO.File]::WriteAllBytes($keyPath,[IO.File]::ReadAllBytes($key.FullName))
    $keyAcl = Get-Acl -LiteralPath $keyPath
    $keyAcl.SetOwner($identity)
    Set-Acl -LiteralPath $keyPath -AclObject $keyAcl
    $hostname = & $ssh @options ('ubuntu@'+$address) hostname
    if ($LASTEXITCODE -eq 0 -and ($hostname -join '').Trim() -eq $vmName) { $verified = $true; break }
  }
  if (!$verified) { throw 'Could not authenticate the existing guest. No guest files changed.' }
  if ($Diagnose) {
    & $ssh @options ('ubuntu@'+$address) 'sudo systemctl status planner-worker.service --no-pager --lines=8; sudo journalctl -u planner-worker.service -n 35 --no-pager; df -h /; date -u; curl -I --max-time 15 https://flowgetapp.vercel.app'
    return
  }
  & $ssh @options ('ubuntu@'+$address) 'sudo systemctl enable planner-worker.service && sudo systemctl reset-failed planner-worker.service && sudo systemctl restart planner-worker.service && sudo systemctl is-active planner-worker.service'
  if ($LASTEXITCODE -ne 0) { throw 'Worker restart failed. Inspect sudo journalctl -u planner-worker -n 30 inside the guest.' }
  Write-Output 'Worker restarted and enabled for future VM boots. Flow should reconnect shortly.'
} finally {
  if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
}
