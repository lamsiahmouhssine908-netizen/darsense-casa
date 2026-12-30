terraform {
  required_version = ">= 1.5.0"
  required_providers {
    huaweicloud = {
      source  = "huaweicloud/huaweicloud"
      version = ">= 1.60.0"
    }
  }
}

provider "huaweicloud" {
  region     = var.region
  access_key = var.access_key
  secret_key = var.secret_key
}

resource "huaweicloud_vpc" "hi_vpc" {
  name = "homeinspector-vpc"
  cidr = "10.0.0.0/16"
}

resource "huaweicloud_vpc_subnet" "hi_subnet" {
  name       = "homeinspector-subnet"
  cidr       = "10.0.1.0/24"
  gateway_ip = "10.0.1.1"
  vpc_id     = huaweicloud_vpc.hi_vpc.id
}

resource "huaweicloud_networking_secgroup" "hi_sg" {
  name        = "homeinspector-sg"
  description = "Security group for HomeInspector RDS, DCS Redis and ECS API"
}

resource "huaweicloud_rds_instance" "hi_rds" {
  name              = "homeinspector-rds"
  flavor            = "rds.mysql.n1.large.2"
  availability_zone = ["${var.region}a"]
  security_group_id = huaweicloud_networking_secgroup.hi_sg.id
  subnet_id         = huaweicloud_vpc_subnet.hi_subnet.id
  vpc_id            = huaweicloud_vpc.hi_vpc.id

  db {
    type     = "MySQL"
    version  = "8.0"
    password = var.db_password
  }

  volume {
    type = "CLOUDSSD"
    size = 40
  }
}

resource "huaweicloud_dcs_instance" "hi_redis" {
  name               = "homeinspector-redis"
  engine             = "Redis"
  engine_version     = "6.0"
  capacity           = 0.125
  flavor             = "redis.ha.xu1.tiny.r2.128"
  availability_zones = ["${var.region}a"]
  vpc_id             = huaweicloud_vpc.hi_vpc.id
  subnet_id          = huaweicloud_vpc_subnet.hi_subnet.id
  password           = var.redis_password
}

resource "huaweicloud_obs_bucket" "hi_obs" {
  bucket        = "homeinspector-media-casablanca"
  acl           = "private"
  force_destroy = false
  encryption    = true
}

output "rds_private_ips" {
  value = huaweicloud_rds_instance.hi_rds.private_ips
}

output "redis_ip" {
  value = huaweicloud_dcs_instance.hi_redis.ip
}

output "obs_bucket_domain" {
  value = huaweicloud_obs_bucket.hi_obs.bucket_domain_name
}
