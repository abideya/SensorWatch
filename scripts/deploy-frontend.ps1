
param(
    [string]$Stack = "SensoWatch-ComputeAPI",
    [string]$Region = "us-east-1"
)

$ErrorActionPreference = "Stop"

function Get-StackOutput {
    param([string]$Key)

    $value = aws cloudformation describe-stacks `
        --stack-name $Stack `
        --region $Region `
        --query "Stacks[0].Outputs[?OutputKey=='$Key'].OutputValue | [0]" `
        --output text

    if ($LASTEXITCODE -ne 0 -or !$value -or $value -eq "None") {
        throw "Output CloudFormation introuvable : $Key"
    }

    return $value.Trim()
}

Write-Host "`n=== SensorWatch Frontend Deployment ===" -ForegroundColor Cyan

$apiUrl = Get-StackOutput -Key "ApiUrl"
$bucket = Get-StackOutput -Key "DashboardBucketName"
$dashboardUrl = Get-StackOutput -Key "DashboardUrl"

$frontendPath = Join-Path $PSScriptRoot "..\frontend"
$frontendPath = [System.IO.Path]::GetFullPath($frontendPath)

$configPath = Join-Path $frontendPath "public\config.js"

Push-Location $frontendPath

try {
    Write-Host "[1/4] Configuration API..."
    @"
// Runtime configuration
window.SENSORWATCH_CONFIG = {
  API_URL: '$apiUrl',
};
"@ | Set-Content $configPath -Encoding utf8

    Write-Host "[2/4] Installation des dépendances..."
    npm ci
    if ($LASTEXITCODE -ne 0) { throw "Échec de npm ci" }

    Write-Host "[3/4] Compilation React/Vite..."
    npm run build
    if ($LASTEXITCODE -ne 0) { throw "Échec de npm run build" }

    Write-Host "[4/4] Publication sur S3..."
    aws s3 sync ".\dist\" "s3://$bucket" --delete --region $Region
    if ($LASTEXITCODE -ne 0) { throw "Échec de la publication S3" }

    Write-Host "`nFrontend déployé avec succès !" -ForegroundColor Green
    Write-Host "API       : $apiUrl"
    Write-Host "Dashboard : $dashboardUrl"
}
finally {
    Pop-Location
}
