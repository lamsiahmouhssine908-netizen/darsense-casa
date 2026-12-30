# HomeInspector B2B IoT BLE 5.0 Firmware (`ESP32-S3`)

**Lead:** Nora Hachem (IoT BLE & Concept Development) · **Enclosure & Packaging:** Abdelbasset Tassine

## Bill of Materials (BOM: 230–400 DH / unit vs. 490 DH B2B Price)
| Component | Interface | Pinout (ESP32-S3) | Purpose |
| :--- | :--- | :--- | :--- |
| **ESP32-S3 DevKit** | BLE 5.0 + Wi-Fi | — | Main MCU + GATT Server (`0x181A`) + Huawei IoTDA |
| **Sensirion SHT40** | I2C (`0x44`) | SDA `GPIO8`, SCL `GPIO9` | Calibrated humidity (±2% RH) & temperature |
| **INMP441 MEMS Mic** | I2S Digital | WS `GPIO4`, SD `GPIO5`, SCK `GPIO6` | WHO acoustic measurement (`<45 dB` night) |
| **LiPo 1200mAh + USB-C** | 3.7V → 3.3V | VIN / GND | >40 property visits per charge |

Flash `homeinspector_ble_iotda.ino` via Arduino IDE / PlatformIO, then pair directly from `/scan` using **Mode B2B Certifié → Appairer Boîtier BLE**.
