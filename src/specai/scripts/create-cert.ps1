$cert = New-SelfSignedCertificate -Type CodeSigning -Subject "CN=specai, O=specai, C=CN" -CertStore "Cert:\CurrentUser\My" -NotAfter (Get-Date).AddYears(3)
$pwd = ConvertTo-SecureString -String "specai-dev-2026" -Force -AsPlainText
$pfxPath = "$env:TEMP\specai-dev-cert.pfx"
Export-PfxCertificate -Cert $cert -FilePath $pfxPath -Password $pwd
Write-Output "SUCCESS: $($cert.Thumbprint)"
Write-Output "PFX: $pfxPath"
