# Blocks other devices on the network from reaching LOOP's local Supabase.
# The Supabase CLI publishes its ports on all interfaces with no bind option;
# Windows Firewall does not filter loopback, so localhost keeps working.
# Scope: TCP 55321-55329 only (LOOP). Other projects' ports are untouched.
#
# Run from an elevated PowerShell:   .\scripts\firewall-block-lan.ps1
# Undo:                              .\scripts\firewall-block-lan.ps1 -Remove

param([switch]$Remove)

$name = 'LOOP local Supabase - block LAN'

if ($Remove) {
  Remove-NetFirewallRule -DisplayName $name -ErrorAction SilentlyContinue
  Write-Output "Removed rule: $name"
  return
}

if (-not (Get-NetFirewallRule -DisplayName $name -ErrorAction SilentlyContinue)) {
  New-NetFirewallRule -DisplayName $name -Direction Inbound -Action Block -Protocol TCP `
    -LocalPort 55321-55329 -Profile Any | Out-Null
}
Write-Output "Active rule: $name (inbound TCP 55321-55329 blocked from the network)"
