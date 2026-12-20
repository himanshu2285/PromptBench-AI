#!/usr/bin/env bash
# One-time setup for a fresh Ubuntu 24.04 EC2 instance.
# Run on the server:  bash server-setup.sh   (then log out and back in)
set -euo pipefail

# 1) 2 GB swap - the Next.js build and pandas/numpy need more than 1 GB RAM
if ! swapon --show | grep -q /swapfile; then
  sudo fallocate -l 2G /swapfile
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile
  sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
fi

# 2) Docker Engine + Compose plugin
if ! command -v docker >/dev/null; then
  curl -fsSL https://get.docker.com | sudo sh
fi
sudo usermod -aG docker "$USER"

# 3) git
sudo apt-get update -y && sudo apt-get install -y git

echo
echo "Done. Log out and SSH back in (so the docker group applies), then:"
echo "  git clone https://github.com/himanshu2285/PromptBench-AI.git && cd PromptBench-AI"
echo "  nano .env      # add POSTGRES_PASSWORD=... and GEMINI_API_KEY=..."
echo "  docker compose -f docker-compose.prod.yml up -d --build"
