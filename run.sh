#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"

echo "=== DocStyle ==="

# Create venv if missing
if [ ! -f ".venv/bin/python" ]; then
  echo "[1/3] Creating virtual environment..."
  python3 -m venv .venv
  echo "[2/3] Installing dependencies (PyTorch + CUDA 12.4 + others)..."
  .venv/bin/pip install --no-cache-dir torch torchvision --index-url https://download.pytorch.org/whl/cu124
  .venv/bin/pip install --no-cache-dir -r requirements.txt
else
  echo "[1/3] Using existing virtual environment."
fi

echo "[2/3] Verifying Ollama..."
curl -sf http://localhost:11434/api/tags > /dev/null && echo "  Ollama OK" || echo "  WARNING: Ollama not reachable at localhost:11434"

echo "[3/3] Starting DocStyle server..."
echo ""
echo "  URL:  http://localhost:8001"
echo "  Note: First AI image generation downloads SDXL-Turbo model (~6 GB)"
echo ""
exec .venv/bin/uvicorn main:app --host 0.0.0.0 --port 8001 --reload
