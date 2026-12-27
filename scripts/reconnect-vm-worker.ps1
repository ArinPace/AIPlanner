# Repair the existing guest without the Multipass daemon or re-enrollment.
param([switch]$Diagnose,[switch]$RepairDns,[switch]$RepairOrigin,[switch]$RepairSandbox,[string[]]$DnsServers)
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
  if ($RepairOrigin) {
    $originRepair = @'
const fs = require('node:fs');
const filename = '/var/lib/planner/worker.json';
const config = JSON.parse(fs.readFileSync(filename, 'utf8'));
console.log('Saved worker URL: ' + new URL(config.origin).origin);
if (new URL(config.origin).origin !== 'https://flowgetapp.vercel.app') {
  config.origin = 'https://flowgetapp.vercel.app/';
  fs.writeFileSync(filename + '.origin-repair', JSON.stringify(config), {mode:0o600});
  fs.renameSync(filename + '.origin-repair', filename);
  console.log('Worker URL migrated to https://flowgetapp.vercel.app');
}
'@
    $encodedOrigin = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($originRepair.Replace("`r`n","`n")))
    & $ssh @options ('ubuntu@'+$address) ('echo '+$encodedOrigin+' | base64 -d | sudo -u planner node')
    if ($LASTEXITCODE -ne 0) { throw 'Could not inspect/update the saved worker URL.' }
    & $ssh @options ('ubuntu@'+$address) 'sudo systemctl restart systemd-resolved && sudo resolvectl flush-caches; curl -I --connect-timeout 10 --max-time 25 https://flowgetapp.vercel.app'
    if ($LASTEXITCODE -ne 0) { throw 'Worker URL verified, but the VM still cannot reach the new hostname. DNS/network repair is required.' }
  }
  if ($RepairDns) {
    if (!$DnsServers.Count) {
      $route = Get-NetRoute -AddressFamily IPv4 -DestinationPrefix '0.0.0.0/0' | Sort-Object RouteMetric | Select-Object -First 1
      if ($route) { $DnsServers = @((Get-DnsClientServerAddress -InterfaceIndex $route.InterfaceIndex -AddressFamily IPv4).ServerAddresses) }
    }
    if (!$DnsServers.Count) { throw 'No host DNS servers found. Pass -DnsServers with the working Windows IPv4 DNS addresses.' }
    foreach ($server in $DnsServers) {
      $parsed = $null
      if ($server -notmatch '^\d{1,3}(\.\d{1,3}){3}$' -or ![Net.IPAddress]::TryParse($server, [ref]$parsed)) { throw 'Use valid IPv4 DNS server addresses.' }
    }
    $dnsList = ($DnsServers | Select-Object -Unique) -join ' '
    Write-Host ('Using Windows DNS servers: ' + $dnsList)
    $dnsRepair = @'
set -Eeu
config=/etc/systemd/resolved.conf.d/flow-dns.conf
mkdir -p /etc/systemd/resolved.conf.d
backup=$(mktemp)
had_config=0
if [ -f "$config" ]; then cp "$config" "$backup"; had_config=1; fi
restore() {
  if [ "$had_config" = 1 ]; then cp "$backup" "$config"; else rm -f "$config"; fi
  systemctl restart systemd-resolved
  rm -f "$backup"
}
trap restore ERR
cat > "$config" <<'DNS'
[Resolve]
DNS=__FLOW_HOST_DNS__
FallbackDNS=
Domains=~.
DNS
systemctl restart systemd-resolved
resolvectl flush-caches
if ! curl -fsSI --connect-timeout 10 --max-time 25 https://flowgetapp.vercel.app || ! curl -fsSI --connect-timeout 10 --max-time 25 https://shibboleth.nyu.edu/; then
  echo 'DNS repair could not restore HTTPS. Restoring previous DNS configuration.'
  restore
  trap - ERR
  exit 1
fi
trap - ERR
rm -f "$backup"
echo 'Planner and NYU HTTPS verified. DNS configuration will survive reboot; rerun this repair if the host network DNS changes.'
'@
    $dnsRepair = $dnsRepair.Replace('__FLOW_HOST_DNS__', $dnsList)
    $encoded = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($dnsRepair.Replace("`r`n","`n")))
    & $ssh @options ('ubuntu@'+$address) ('echo '+$encoded+' | base64 -d | sudo bash')
    if ($LASTEXITCODE -ne 0) { throw 'DNS/HTTPS verification failed; previous resolver settings restored. Worker was not restarted.' }
  }
  if ($RepairSandbox) {
    $sandboxSource = (Invoke-WebRequest -UseBasicParsing 'https://raw.githubusercontent.com/ArinPace/AIPlanner/94c1cf2ebbfdcc8c7a209d9d8b22354be9c2f2ec/worker/configure-sandbox.sh').Content
    $encodedSandbox = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($sandboxSource.Replace("`r`n","`n")))
    & $ssh @options ('ubuntu@'+$address) ('echo '+$encodedSandbox+' | base64 -d | sudo bash')
    if ($LASTEXITCODE -ne 0) { throw 'Sandbox prerequisite repair failed. Workspace isolation remains enabled; inspect the output above.' }
  }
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
