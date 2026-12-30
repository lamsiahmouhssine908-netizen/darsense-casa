variable "region" {
  description = "Huawei Cloud region (e.g., af-south-1 or eu-west-101)"
  type        = string
  default     = "af-south-1"
}

variable "access_key" {
  description = "Huawei Cloud IAM Access Key"
  type        = string
  sensitive   = true
}

variable "secret_key" {
  description = "Huawei Cloud IAM Secret Key"
  type        = string
  sensitive   = true
}

variable "db_password" {
  description = "Root password for Huawei Cloud RDS MySQL 8.0"
  type        = string
  sensitive   = true
}

variable "redis_password" {
  description = "Password for Huawei Cloud DCS Redis 6.0"
  type        = string
  sensitive   = true
}
