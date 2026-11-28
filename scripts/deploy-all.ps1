
param(
    [string]$Region = "us-east-1",
    [string]$Bucket = "sensorwatch-code-992382830690",
    [switch]$BackendOnly,
    [switch]$FrontendOnly
)

$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent $PSScriptRoot

if ($BackendOnly -and $FrontendOnly) {
    throw "Choisis BackendOnly ou FrontendOnly, pas les deux."
}

Write-Host "`n======================================" -ForegroundColor Cyan
Write-Host "       SENSORWATCH DEPLOYMENT" -ForegroundColor Cyan
Write-Host "======================================" -ForegroundColor Cyan

# Backend
if (-not $FrontendOnly) {
    Write-Host "`n[1/2] Backend deployment..." -ForegroundColor Yellow

    if (-not (Get-Command aws -ErrorAction SilentlyContinue)) {
        throw "AWS CLI introuvable."
    }

    & "$ProjectRoot\backend\build-and-deploy.ps1" -Bucket $Bucket -Region $Region

    if (-not $?) {
        throw "Echec du deploiement backend."
    }
}

# Frontend
if (-not $BackendOnly) {
    Write-Host "`n[2/2] Frontend deployment..." -ForegroundColor Yellow

    if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
        throw "npm introuvable."
    }

    & "$ProjectRoot\scripts\deploy-frontend.ps1" -Stack "SensoWatch-ComputeAPI" -Region $Region

    if (-not $?) {
        throw "Echec du deploiement frontend."
    }
}

Write-Host "`nSensorWatch deployment termine !" -ForegroundColor Green
