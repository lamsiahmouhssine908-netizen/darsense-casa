# HomeInspector — AI & IoT Smart Housing Lab Powered by Huawei Cloud

> **11th Huawei ICT Competition 2026–2027 · Northern Africa (Morocco) · Topic 1: Creating Innovative AI Applications Powered by Huawei Cloud**  
> **Faculty of Sciences Ben M'Sick (FSBM) — Université Hassan II de Casablanca**  
> **Team:** Mouhssine Lamsiah *(Team Leader · Marketing, Web Dev & UI/UX)* · Nora Hachem *(Lead IoT BLE & Concept Dev)* · Abdelbasset Tassine *(Lead Branding & Design)*

HomeInspector turns any smartphone into an AI housing inspection laboratory in **25 seconds (Zero-Hardware)**: 3D seasonal sunlight & wind, **IEC 61672-1 FFT/RT60 acoustics** (`<45 dB` WHO), 360° wall moisture/mold **Computer Vision (ModelArts + MindSpore Lite)**, real indoor 4G/5G throughput, OpenStreetMap walkable amenities, a live **Low-CO₂ Renovation Simulator**, B2B calibrated **BLE 5.0 IoT box (Huawei IoTDA)**, and an interactive **Huawei Cloud AI Agent & Smart City Command Center (`/cloud-ops`)**.

## Complete Topic 1 Architecture Map

| Layer | Key Files in Repository | Role |
| :--- | :--- | :--- |
| **AI Agents & Huawei Cloud Skills** | `ai-agent-skills/SKILL.md`, `ai-agent-skills/huawei-cloud-agent.ts`, `ai-agent-skills/deploy-huawei-cloud.sh`, `app/api/huawei-agent/route.ts`, `app/cloud-ops/page.tsx` | Automated provisioning plans (RDS + DCS Redis + OBS), live cache/DB latency benchmarks, troubleshooting & Smart City 5G Dead Zone analytics |
| **Huawei Cloud RDS (MySQL 8 / GaussDB)** | `lib/huawei/rds.ts`, `huawei/schema.sql`, `app/api/scans/*` | Law 09-08 anonymized persistence for scans, WHO profiles, IoT fleet & verified QR badges |
| **Huawei Cloud DCS for Redis** | `lib/huawei/redis.ts`, `app/api/neighborhood`, `app/api/heatmap` | `<10 ms` cache for QR reports, OpenStreetMap Overpass geo-tiles & Casablanca Smart City heatmaps |
| **Huawei Cloud ModelArts & MindSpore Lite** | `lib/huawei/modelarts.ts`, `ai/modelarts_train_wall_cv.py`, `app/api/analyze-wall`, `app/api/health-match` | 360° wall defect vision model training, MindSpore Lite `.ms` edge quantization (`<120 ms` offline), and WHO contextual scoring |
| **Huawei Cloud IoTDA & BLE 5.0 Hardware** | `lib/huawei/iotda.ts`, `components/BleBoxConnector.tsx`, `firmware/homeinspector_ble_iotda.ino` | ESP32-S3 + SHT40 (±2% RH) + INMP441 MEMS mic firmware, Web Bluetooth pairing & HMAC-SHA256 QR badge certification |
| **Infrastructure as Code & Containers** | `infra/main.tf`, `infra/variables.tf`, `Dockerfile`, `docker-compose.yml` | Declarative Terraform provisioning on Huawei Cloud + 1-command local RDS/Redis stack |

## Quick Start

### 1. Local Demo Mode (Zero external keys needed)
```bash
npm install
cp .env.example .env.local
npm run dev
```
Open:
- `http://localhost:3000` — Citizen 25s Scanner & Landing
- `http://localhost:3000/scan` — 5-Step Sensor Lab + B2B BLE Box (`Démo IoTDA`)
- `http://localhost:3000/report` — Home Score + Low-CO₂ Renovation Simulator + Verified QR Badge
- `http://localhost:3000/explore` — Interactive Casablanca Map & AI Search
- `http://localhost:3000/cloud-ops` — **Huawei Cloud AI Agent & Smart City 5G Command Center**

### 2. Full Local RDS + DCS Redis Stack (Docker)
```bash
docker compose up -d
npm run dev
```
Check live cloud telemetry at `GET http://localhost:3000/api/cloud-status`.

### 3. Automated Deployment on Huawei Cloud (AI Agent Skill / Terraform)
```bash
chmod +x ai-agent-skills/deploy-huawei-cloud.sh
./ai-agent-skills/deploy-huawei-cloud.sh
```
