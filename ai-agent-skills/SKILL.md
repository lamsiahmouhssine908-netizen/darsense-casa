---
name: homeinspector-huawei-cloud-ops
description: AI Agent Skill for rapid provisioning, benchmarking, troubleshooting, and deployment of HomeInspector on Huawei Cloud (RDS MySQL 8.0, DCS for Redis, OBS, ModelArts, and IoTDA).
version: 2.1.0
competition: 11th Huawei ICT Competition 2026-2027 (Topic 1)
---

# Huawei Cloud AI DevOps Agent Skills — HomeInspector

This skill package allows AI coding/DevOps agents (and the built-in `/cloud-ops` interactive console) to automate the full Huawei Cloud lifecycle:

## Available Executable Skills
1. **`provision_rds_redis_plan`**
   - Validates Terraform IaC (`infra/main.tf`) for VPC, Huawei Cloud RDS (MySQL 8.0), DCS for Redis 6.0, and encrypted OBS bucket.
   - Estimates monthly pilot cost and checks Law 09-08 encryption flags.
2. **`benchmark_redis_rds`**
   - Executes live ping + read/write latency tests against Huawei Cloud DCS for Redis and RDS (gracefully reporting local fallback metrics when offline).
3. **`diagnose_and_troubleshoot`**
   - Audits all 6 Huawei Cloud services (`RDS`, `DCS Redis`, `ModelArts Vision`, `ModelArts LLM`, `IoTDA`, `OBS`), detects misconfigurations, verifies Law 09-08 GPS grid rounding, and generates copy-paste remediation commands.
4. **`verify_iotda_fleet`**
   - Signs and verifies a cryptographic `HMAC-SHA256` payload for B2B BLE 5.0 hardware box `HI-BLE-FSBM-001` (ESP32-S3 + SHT40 ±2% RH + INMP441 MEMS mic).
5. **`smart_city_5g_brief`**
   - Aggregates anonymized Casablanca scans from RDS/Redis to flag **Indoor 5G Dead Zones (<15 Mbps)**, **WHO Night Noise Alerts (>45 dB)**, and **High-Humidity Coastal Risk Zones (>65%)**.
