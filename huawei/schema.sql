-- ============================================================================
-- HomeInspector — Huawei Cloud RDS Schema (MySQL 8.0 / GaussDB)
-- Moroccan Law 09-08 Compliant: zero personal medical PII stored.
-- ============================================================================
CREATE DATABASE IF NOT EXISTS homeinspector_db
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE homeinspector_db;

CREATE TABLE IF NOT EXISTS property_scans (
  id                     VARCHAR(64) PRIMARY KEY,
  title                  VARCHAR(180) NOT NULL,
  neighborhood           VARCHAR(120) NOT NULL,
  lat_grid               DECIMAL(7,4) NOT NULL,
  lng_grid               DECIMAL(7,4) NOT NULL,
  created_at             DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  profile                VARCHAR(32) NOT NULL DEFAULT 'standard',
  custom_note            TEXT NULL,
  global_score           TINYINT UNSIGNED NOT NULL DEFAULT 0,
  noise_db               DECIMAL(5,2) NOT NULL DEFAULT 45.0,
  humidity_risk          TINYINT UNSIGNED NOT NULL DEFAULT 30,
  net_5g_mbps            DECIMAL(6,2) NOT NULL DEFAULT 25.0,
  iot_certified          BOOLEAN NOT NULL DEFAULT FALSE,
  iot_device_id          VARCHAR(64) NULL,
  iotda_signature        VARCHAR(128) NULL,
  solar_json             JSON NOT NULL,
  acoustic_json          JSON NOT NULL,
  wall_json              JSON NOT NULL,
  network_json           JSON NOT NULL,
  amenities_json         JSON NOT NULL,
  neighborhood_json      JSON NULL,
  health_match_json      JSON NOT NULL,
  iot_cert_json          JSON NULL,
  INDEX idx_neighborhood (neighborhood),
  INDEX idx_created_at (created_at),
  INDEX idx_geo_tile (lat_grid, lng_grid)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS iot_devices (
  device_id       VARCHAR(64) PRIMARY KEY,
  ble_name        VARCHAR(80) NOT NULL,
  agency_name     VARCHAR(140) NULL,
  firmware_ver    VARCHAR(32) DEFAULT '1.0.0-ble5',
  calibrated_at   DATETIME DEFAULT CURRENT_TIMESTAMP,
  status          ENUM('active', 'revoked', 'maintenance') DEFAULT 'active'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS agent_audit_logs (
  id              BIGINT AUTO_INCREMENT PRIMARY KEY,
  skill_name      VARCHAR(64) NOT NULL,
  status          ENUM('ok', 'degraded', 'error') NOT NULL DEFAULT 'ok',
  latency_ms      INT UNSIGNED NOT NULL DEFAULT 0,
  summary         VARCHAR(255) NOT NULL,
  executed_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_skill_time (skill_name, executed_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO iot_devices (device_id, ble_name, agency_name, firmware_ver, status)
VALUES ('HI-BLE-FSBM-001', 'HomeInspector-BLE-01', 'FSBM Casablanca Pilote', '1.0.0-ble5', 'active');
