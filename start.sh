#!/usr/bin/env bash
set -e

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "Starting ShieldAI Backend (FastAPI on http://127.0.0.1:8000)..."
"$DIR/.venv/bin/python" -m uvicorn backend.main:app --host 127.0.0.1 --port 8000 &
BACKEND_PID=$!

cleanup() {
  echo ""
  echo "Stopping servers..."
  kill "$BACKEND_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

echo "Starting ShieldAI Frontend (React + Vite on http://localhost:5173)..."
cd "$DIR/frontend"
npm run dev
