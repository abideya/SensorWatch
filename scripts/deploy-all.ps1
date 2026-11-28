
param(
    [string]$Region = "us-east-1",
    [string]$Bucket = "sensorwatch-code-992382830690",
    [switch]$BackendOnly,
    [switch]$FrontendOnly
)

$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent $PSScriptRoot

Write-Host "`n======================================" -ForegroundColor Cyan
Write-Host "       SENSORWATCH DEPLOYMENT" -ForegroundColor Cyan
Write-Host "======================================`n" -ForegroundColor Cyan

# Vérification des outils
foreach ($tool in @("aws", "npm")) {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
        throw "Outil manquant : $tool"
    }
}

# Backend
if (-not $FrontendOnly) {
    Write-Host "`n[1/2] Déploiement du backend..." -ForegroundColor Yellow

    & "$ProjectRoot\backend\build-and-deploy.ps1" `
        -Bucket $Bucket `
        -Region $Region

    if ($LASTEXITCODE -ne 0) {
        throw "Échec du déploiement backend."
    }
}

# Frontend
if (-not $BackendOnly) {
    Write-Host "`n[2/2] Déploiement du frontend..." -ForegroundColor Yellow

    & "$ProjectRoot\scripts\deploy-frontend.ps1"
        -Stack "SensoWatch-ComputeAPI" `
        -Region $Region

    if ($LASTEXITCODE -ne 0) {
        throw "Échec du déploiement frontend."
    }
}

Write-Host "`nSensorWatch deployment terminé !" -ForegroundColor Green
