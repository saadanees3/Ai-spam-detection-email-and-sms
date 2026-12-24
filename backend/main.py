"""
FastAPI backend for AI Email & SMS Spam Detection Dashboard.
Serves predictions from the Colab-trained models in ../models/.
"""

import json
import re
import sys
import time
from pathlib import Path
from typing import Literal

import joblib
import numpy as np
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

# ---------------------------------------------------------------------------
# Must match the preprocessor function used in train_colab.py during pickling
# ---------------------------------------------------------------------------
def clean_text(text: str) -> str:
    """Light, fast text normalization suitable for TF-IDF spam detection."""
    if not isinstance(text, str):
        return ""
    text = text.lower()
    text = re.sub(r"http\S+|www\.\S+", " URLTOKEN ", text)
    text = re.sub(r"\S+@\S+", " EMAILTOKEN ", text)
    text = re.sub(r"\b\d{4,}\b", " NUMTOKEN ", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text


# Ensure joblib finds `clean_text` on __main__ even when launched via uvicorn
setattr(sys.modules["__main__"], "clean_text", clean_text)

ROOT_DIR = Path(__file__).resolve().parent.parent
MODELS_DIR = ROOT_DIR / "models"

MODEL_FILES = {
    "email": MODELS_DIR / "email_spam_model.joblib",
    "sms": MODELS_DIR / "sms_spam_model.joblib",
    "unified": MODELS_DIR / "unified_spam_model.joblib",
}

METADATA_FILE = MODELS_DIR / "metadata.json"

# Suspicious signal patterns for explainability badges in the UI
SIGNAL_PATTERNS = [
    ("Contains URL / link", re.compile(r"(https?://|www\.)", re.I)),
    ("Urgency wording", re.compile(r"\b(urgent|immediately|act now|suspended|expire|limited time|final notice|last chance)\b", re.I)),
    ("Money / prize lure", re.compile(r"\b(win|winner|won|prize|free|cash|reward|jackpot|claim|bonus|\$|£|usd|rs\.?)\b", re.I)),
    ("Account / OTP request", re.compile(r"\b(verify|password|login|bank|account|otp|pin|credit card|cvv|click here)\b", re.I)),
    ("Phone / shortcode CTA", re.compile(r"\b(call|txt|text|reply|sms)\b.*\b\d{4,}\b", re.I)),
    ("Excessive uppercase", re.compile(r"\b[A-Z]{4,}\b")),
]

# ---------------------------------------------------------------------------
# Load models & metadata at startup
# ---------------------------------------------------------------------------
models: dict[str, object] = {}
metadata: dict = {}


def load_artifacts() -> None:
    if not METADATA_FILE.exists():
        raise FileNotFoundError(f"Missing metadata file: {METADATA_FILE}")
    with open(METADATA_FILE, "r", encoding="utf-8") as f:
        loaded_meta = json.load(f)
    metadata.clear()
    metadata.update(loaded_meta)

    for key, path in MODEL_FILES.items():
        if not path.exists():
            raise FileNotFoundError(f"Missing model file: {path}")
        models[key] = joblib.load(path)


load_artifacts()

# ---------------------------------------------------------------------------
# FastAPI app setup
# ---------------------------------------------------------------------------
app = FastAPI(
    title="ShieldAI — Email & SMS Spam Detection API",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class PredictRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=25000)
    mode: Literal["auto", "email", "sms"] = "auto"


class BatchPredictRequest(BaseModel):
    items: list[str] = Field(..., min_length=1, max_length=50)
    mode: Literal["auto", "email", "sms"] = "auto"


def resolve_model_key(mode: str, text: str) -> str:
    if mode in ("email", "sms"):
        return mode
    # Unified model for Auto mode
    return "unified"


def extract_signals(text: str) -> list[str]:
    found = []
    for label, pattern in SIGNAL_PATTERNS:
        if pattern.search(text):
            found.append(label)
    return found


def get_risk_level(spam_prob: float) -> str:
    if spam_prob >= 0.85:
        return "high"
    if spam_prob >= 0.50:
        return "medium"
    if spam_prob >= 0.25:
        return "low"
    return "safe"


def run_prediction(text: str, mode: str) -> dict:
    cleaned_input = text.strip()
    if not cleaned_input:
        raise HTTPException(status_code=400, detail="Message text cannot be empty.")

    model_key = resolve_model_key(mode, cleaned_input)
    model = models[model_key]

    t0 = time.perf_counter()
    proba = model.predict_proba([cleaned_input])[0]
    latency_ms = round((time.perf_counter() - t0) * 1000, 2)

    ham_prob = float(proba[0])
    spam_prob = float(proba[1])
    is_spam = spam_prob >= 0.5

    return {
        "label": "SPAM" if is_spam else "HAM",
        "is_spam": is_spam,
        "confidence": round((spam_prob if is_spam else ham_prob) * 100, 2),
        "spam_probability": round(spam_prob * 100, 2),
        "ham_probability": round(ham_prob * 100, 2),
        "risk_level": get_risk_level(spam_prob),
        "mode_requested": mode,
        "model_used": model_key,
        "model_algorithm": metadata["models"][model_key]["best_model"],
        "signals": extract_signals(cleaned_input),
        "stats": {
            "characters": len(cleaned_input),
            "words": len(cleaned_input.split()),
            "cleaned_preview": clean_text(cleaned_input)[:180],
        },
        "latency_ms": latency_ms,
    }


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "models_loaded": list(models.keys()),
        "created_at": metadata.get("created_at"),
    }


@app.get("/api/metrics")
def get_metrics():
    return metadata


@app.post("/api/predict")
def predict(req: PredictRequest):
    return run_prediction(req.text, req.mode)


@app.post("/api/predict-batch")
def predict_batch(req: BatchPredictRequest):
    results = []
    for raw in req.items:
        txt = raw.strip()
        if not txt:
            continue
        res = run_prediction(txt, req.mode)
        res["text_preview"] = txt[:140] + ("..." if len(txt) > 140 else "")
        results.append(res)

    if not results:
        raise HTTPException(status_code=400, detail="No non-empty messages provided.")

    spam_count = sum(1 for r in results if r["is_spam"])
    return {
        "mode": req.mode,
        "total": len(results),
        "spam_count": spam_count,
        "ham_count": len(results) - spam_count,
        "results": results,
    }


# ---------------------------------------------------------------------------
# Serve built React dashboard (frontend/dist) in production / Render deploy
# ---------------------------------------------------------------------------
FRONTEND_DIST = ROOT_DIR / "frontend" / "dist"
if FRONTEND_DIST.exists():
    assets_dir = FRONTEND_DIST / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str):
        candidate = (FRONTEND_DIST / full_path).resolve()
        if (
            full_path
            and candidate.is_file()
            and str(candidate).startswith(str(FRONTEND_DIST.resolve()))
        ):
            return FileResponse(str(candidate))
        return FileResponse(str(FRONTEND_DIST / "index.html"))


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("main:app", host="127.0.0.1", port=8000, reload=False)
