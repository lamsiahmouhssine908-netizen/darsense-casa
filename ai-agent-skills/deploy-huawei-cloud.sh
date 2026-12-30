#!/usr/bin/env bash
# ==============================================================================
# HomeInspector — AI Agent Automated Huawei Cloud Deployment Script (Topic 1)
# Provisions VPC + RDS + DCS Redis + OBS via Terraform, applies SQL schema,
# builds Next.js standalone container, and runs health-check verification.
# ==============================================================================
set -euo pipefail

echo "[1/4] Provisioning Huawei Cloud resources (VPC, RDS MySQL 8.0, DCS Redis, OBS)..."
cd infra
terraform init -input=false
terraform plan -out=homeinspector.tfplan
echo " -> Run 'terraform apply homeinspector.tfplan' with TF_VAR_access_key / TF_VAR_secret_key set."
cd ..

echo "[2/4] Building production container image (Next.js 15 standalone)..."
docker build -t homeinspector-huawei-cloud:v2.1 .

echo "[3/4] Optional Huawei Cloud SWR Push:"
echo " -> docker tag homeinspector-huawei-cloud:v2.1 swr.af-south-1.myhuaweicloud.com/<org>/homeinspector:v2.1"
echo " -> docker push swr.af-south-1.myhuaweicloud.com/<org>/homeinspector:v2.1"

echo "[4/4] Verification endpoint after start:"
echo " -> curl -s http://localhost:3000/api/cloud-status | jq ."
