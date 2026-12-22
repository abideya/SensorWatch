#!/usr/bin/env bash
# SensorWatch - deploie les 4 stacks dans l'ordre (a lancer dans AWS CloudShell)
# Usage : JWT_SECRET='au-moins-16-caracteres' ADMIN_EMAIL='vous@exemple.com' ./deploy.sh <bucket-des-zips>
set -euo pipefail
cd "$(dirname "$0")"

export AWS_DEFAULT_REGION=us-east-1
P=SensorWatch
CODE_BUCKET=${1:?"Indiquez le bucket S3 contenant lambda/*.zip"}
: "${JWT_SECRET:?Definissez JWT_SECRET (16 caracteres minimum)}"

for f in authorizer ingest devices-query analyze offline-check aggregate-export; do
  aws s3api head-object --bucket "$CODE_BUCKET" --key "lambda/$f.zip" >/dev/null \
    || { echo "Manquant : s3://$CODE_BUCKET/lambda/$f.zip"; exit 1; }
done

# EventBridge Scheduler exige que LabRole fasse confiance a scheduler.amazonaws.com
TRUST=$(aws iam get-role --role-name LabRole \
  --query "Role.AssumeRolePolicyDocument.Statement[].Principal.Service" --output text)
if [[ "$TRUST" == *scheduler.amazonaws.com* ]]; then USE_SCHEDULER=true; else USE_SCHEDULER=false; fi
echo "EventBridge Scheduler : $USE_SCHEDULER"

out() { aws cloudformation describe-stacks --stack-name "$1" \
  --query "Stacks[0].Outputs[?OutputKey=='$2'].OutputValue" --output text; }
deploy() { aws cloudformation deploy --no-fail-on-empty-changeset --stack-name "$1" --template-file "$2" "${@:3}"; }

deploy $P-network 01-network.yaml
deploy $P-data    02-data-messaging.yaml
deploy $P-compute 03-compute-api.yaml --parameter-overrides \
  PrivateSubnetAId="$(out $P-network PrivateSubnetAId)" \
  PrivateSubnetBId="$(out $P-network PrivateSubnetBId)" \
  LambdaSecurityGroupId="$(out $P-network LambdaSecurityGroupId)" \
  ExportsBucketName="$(out $P-data ExportsBucketName)" \
  CodeBucket="$CODE_BUCKET" JwtSecret="$JWT_SECRET" \
  UseEventBridgeScheduler="$USE_SCHEDULER"

# Publie la derniere version de l'API (utile lors d'une mise a jour)
aws apigateway create-deployment --rest-api-id "$(out $P-compute RestApiId)" \
  --stage-name "$(out $P-compute ApiStageName)" >/dev/null

deploy $P-monitoring 04-frontend-monitoring.yaml --parameter-overrides AdminEmail="${ADMIN_EMAIL:-}"

echo "API       : $(out $P-compute ApiUrl)"
echo "Dashboard : $(out $P-compute DashboardUrl)"
echo "Bucket    : $(out $P-compute DashboardBucketName)"
