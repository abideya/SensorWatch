param(
    [string]$Stack = "SensoWatch-ComputeAPI",
    [string]$Region = "us-east-1"
)

$ErrorActionPreference = "Stop"

function Get-StackOutput($key) {
    $value = aws cloudformation describe-stacks `
        --stack-name $Stack `
        --region $Region `
        --query "Stacks[0].Outputs[?OutputKey=='$key'].OutputValue | [0]" `
        --output text

    if ($LASTEXITCODE -ne 0 -or !$value -or $value -eq "None") {
        throw "Output CloudFormation introuvable : $key"
    }

    return $value
}

Write-Host "Récupération de la configuration AWS..."

$apiUrl = Get-StackOutput "ApiUrl"
$bucket = Get-StackOutput "DashboardBucketName"

$frontendPath = Join-Path $PSScriptRoot "..\frontend"
$frontendPath = [System.IO.Path]::GetFullPath($frontendPath)

Push-Location $frontendPath

try {
    Write-Host "Installation des dépendances..."
    npm ci
    if ($LASTEXITCODE -ne 0) { throw "Échec de npm ci" }

    Write-Host "Compilation du frontend..."
    npm run build
    if ($LASTEXITCODE -ne 0) { throw "Échec de npm run build" }

    "window.SENSORWATCH_CONFIG = { API_URL: '$apiUrl' };" |
        Set-Content ".\dist\config.js" -Encoding utf8

    Write-Host "Publication sur S3..."
    aws s3 sync ".\dist\" "s3://$bucket" --delete --region $Region
    if ($LASTEXITCODE -ne 0) { throw "Échec de la synchronisation S3" }

    Write-Host "Frontend déployé avec succès !" -ForegroundColor Green
}
finally {
    Pop-Location
}