"""
AI Email & SMS Spam Detection - Google Colab Training Script
Trains and compares multiple ML models separately for:
  1. Email dataset  (Email_Clean (1).csv.gz)
  2. SMS dataset    (sms_spam_collection.zip)
  3. Unified model  (Email + SMS combined for Auto mode)

Outputs:
  - models/email_spam_model.joblib
  - models/sms_spam_model.joblib
  - models/unified_spam_model.joblib
  - models/metadata.json
  - spam_models.zip (auto-downloaded in Google Colab)
"""

import json
import os
import platform
import re
import sys
import zipfile
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import sklearn
from sklearn.calibration import CalibratedClassifierCV
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    accuracy_score,
    classification_report,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
)
from sklearn.model_selection import train_test_split
from sklearn.naive_bayes import MultinomialNB
from sklearn.pipeline import Pipeline
from sklearn.svm import LinearSVC

# ---------------------------------------------------------------------------
# 1. Config & File Paths
# ---------------------------------------------------------------------------
RANDOM_STATE = 42
TEST_SIZE = 0.20
OUTPUT_DIR = Path("models")
ZIP_PATH = Path("spam_models.zip")

EMAIL_CANDIDATES = [
    Path("Email_Clean (1).csv.gz"),
    Path("/content/Email_Clean (1).csv.gz"),
]
SMS_CANDIDATES = [
    Path("sms_spam_collection.zip"),
    Path("/content/sms_spam_collection.zip"),
]


def find_file(candidates: list[Path], label: str) -> Path:
    for path in candidates:
        if path.exists():
            return path
    raise FileNotFoundError(
        f"{label} file not found. Looked in: {[str(p) for p in candidates]}"
    )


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


# ---------------------------------------------------------------------------
# 2. Load & Clean Datasets
# ---------------------------------------------------------------------------
def load_email_dataset(path: Path) -> pd.DataFrame:
    print(f"\n[LOAD] Email dataset: {path}")
    df = pd.read_csv(path, compression="gzip", low_memory=False)
    df = df[["body", "label"]].copy()
    df.columns = ["text", "label"]
    df["text"] = df["text"].fillna("").astype(str).str.strip()
    df["label"] = pd.to_numeric(df["label"], errors="coerce")
    df = df.dropna(subset=["label"])
    df["label"] = df["label"].astype(int)
    df = df[df["label"].isin([0, 1])]
    df = df[df["text"] != ""]
    before = len(df)
    df = df.drop_duplicates(subset=["text"]).reset_index(drop=True)
    print(
        f"  Cleaned: {len(df):,} rows (dropped {before - len(df):,} duplicates) | "
        f"Ham: {(df['label'] == 0).sum():,} | Spam: {(df['label'] == 1).sum():,}"
    )
    return df


def load_sms_dataset(path: Path) -> pd.DataFrame:
    print(f"\n[LOAD] SMS dataset: {path}")
    rows = []
    with zipfile.ZipFile(path) as zf:
        target = next(
            (n for n in zf.namelist() if n.endswith("SMSSpamCollection")), None
        )
        if target is None:
            raise FileNotFoundError("SMSSpamCollection not found inside zip.")
        with zf.open(target) as f:
            for raw_line in f:
                line = raw_line.decode("utf-8", errors="replace").rstrip("\r\n")
                parts = line.split("\t", 1)
                if len(parts) != 2:
                    continue
                lbl, msg = parts[0].strip().lower(), parts[1].strip()
                if lbl in ("ham", "spam") and msg:
                    rows.append((msg, 1 if lbl == "spam" else 0))

    df = pd.DataFrame(rows, columns=["text", "label"])
    before = len(df)
    df = df.drop_duplicates(subset=["text"]).reset_index(drop=True)
    print(
        f"  Cleaned: {len(df):,} rows (dropped {before - len(df):,} duplicates) | "
        f"Ham: {(df['label'] == 0).sum():,} | Spam: {(df['label'] == 1).sum():,}"
    )
    return df


# ---------------------------------------------------------------------------
# 3. Build, Train & Compare Models
# ---------------------------------------------------------------------------
def get_candidates(max_features: int, balanced: bool) -> dict[str, Pipeline]:
    class_weight = "balanced" if balanced else None

    def make_tfidf() -> TfidfVectorizer:
        return TfidfVectorizer(
            preprocessor=clean_text,
            ngram_range=(1, 2),
            max_features=max_features,
            min_df=2,
            sublinear_tf=True,
            dtype=np.float32,
        )

    return {
        "MultinomialNB": Pipeline(
            [
                ("tfidf", make_tfidf()),
                ("clf", MultinomialNB(alpha=0.1)),
            ]
        ),
        "LogisticRegression": Pipeline(
            [
                ("tfidf", make_tfidf()),
                (
                    "clf",
                    LogisticRegression(
                        C=2.0,
                        max_iter=1000,
                        class_weight=class_weight,
                        random_state=RANDOM_STATE,
                    ),
                ),
            ]
        ),
        "CalibratedLinearSVC": Pipeline(
            [
                ("tfidf", make_tfidf()),
                (
                    "clf",
                    CalibratedClassifierCV(
                        LinearSVC(
                            C=1.0,
                            class_weight=class_weight,
                            random_state=RANDOM_STATE,
                        ),
                        cv=3,
                        method="sigmoid",
                    ),
                ),
            ]
        ),
    }


def train_and_select_best(
    name: str,
    df: pd.DataFrame,
    max_features: int,
    balanced: bool,
) -> tuple[Pipeline, dict]:
    print("\n" + "=" * 65)
    print(f"TRAINING: {name.upper()} MODEL ({len(df):,} unique rows)")
    print("=" * 65)

    X_train, X_test, y_train, y_test = train_test_split(
        df["text"],
        df["label"],
        test_size=TEST_SIZE,
        random_state=RANDOM_STATE,
        stratify=df["label"],
    )

    candidates = get_candidates(max_features=max_features, balanced=balanced)
    results = {}
    best_model_name = None
    best_pipeline = None
    best_f1 = -1.0

    for model_name, pipeline in candidates.items():
        print(f"\n--> Fitting {model_name}...")
        pipeline.fit(X_train, y_train)
        y_pred = pipeline.predict(X_test)
        y_proba = pipeline.predict_proba(X_test)[:, 1]

        metrics = {
            "accuracy": round(float(accuracy_score(y_test, y_pred)), 5),
            "precision": round(float(precision_score(y_test, y_pred, zero_division=0)), 5),
            "recall": round(float(recall_score(y_test, y_pred, zero_division=0)), 5),
            "f1": round(float(f1_score(y_test, y_pred, zero_division=0)), 5),
            "roc_auc": round(float(roc_auc_score(y_test, y_proba)), 5),
            "confusion_matrix": confusion_matrix(y_test, y_pred).tolist(),
        }
        results[model_name] = metrics

        print(
            f"    Accuracy: {metrics['accuracy']:.4f} | "
            f"Precision: {metrics['precision']:.4f} | "
            f"Recall: {metrics['recall']:.4f} | "
            f"F1: {metrics['f1']:.4f} | "
            f"ROC-AUC: {metrics['roc_auc']:.4f}"
        )

        if metrics["f1"] > best_f1:
            best_f1 = metrics["f1"]
            best_model_name = model_name
            best_pipeline = pipeline

    print(f"\n[BEST {name.upper()}] {best_model_name} (F1 = {best_f1:.4f})")
    best_preds = best_pipeline.predict(X_test)
    print(classification_report(y_test, best_preds, target_names=["Ham", "Spam"], digits=4))

    summary = {
        "rows_total": int(len(df)),
        "ham_count": int((df["label"] == 0).sum()),
        "spam_count": int((df["label"] == 1).sum()),
        "train_rows": int(len(X_train)),
        "test_rows": int(len(X_test)),
        "best_model": best_model_name,
        "best_metrics": results[best_model_name],
        "all_models": results,
    }
    return best_pipeline, summary


# ---------------------------------------------------------------------------
# 4. Main Pipeline
# ---------------------------------------------------------------------------
def main() -> None:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

    email_path = find_file(EMAIL_CANDIDATES, "Email dataset")
    sms_path = find_file(SMS_CANDIDATES, "SMS dataset")

    email_df = load_email_dataset(email_path)
    sms_df = load_sms_dataset(sms_path)

    # Combined dataframe for unified/auto mode
    unified_df = pd.concat([email_df, sms_df], ignore_index=True)
    unified_df = unified_df.drop_duplicates(subset=["text"]).reset_index(drop=True)

    # Train 3 models
    email_model, email_info = train_and_select_best(
        name="email", df=email_df, max_features=50000, balanced=False
    )
    sms_model, sms_info = train_and_select_best(
        name="sms", df=sms_df, max_features=20000, balanced=True
    )
    unified_model, unified_info = train_and_select_best(
        name="unified", df=unified_df, max_features=60000, balanced=False
    )

    # Save models
    joblib.dump(email_model, OUTPUT_DIR / "email_spam_model.joblib", compress=3)
    joblib.dump(sms_model, OUTPUT_DIR / "sms_spam_model.joblib", compress=3)
    joblib.dump(unified_model, OUTPUT_DIR / "unified_spam_model.joblib", compress=3)

    metadata = {
        "created_at": datetime.now(timezone.utc).isoformat(),
        "environment": {
            "python": platform.python_version(),
            "sklearn": sklearn.__version__,
            "joblib": joblib.__version__,
            "pandas": pd.__version__,
            "numpy": np.__version__,
        },
        "models": {
            "email": email_info,
            "sms": sms_info,
            "unified": unified_info,
        },
    }
    with open(OUTPUT_DIR / "metadata.json", "w", encoding="utf-8") as f:
        json.dump(metadata, f, indent=2)

    # Quick sanity check
    print("\n" + "=" * 65)
    print("SANITY CHECK PREDICTIONS")
    print("=" * 65)
    samples = [
        ("sms", "CONGRATULATIONS! You won a $1000 prize! Call 0800123456 now to claim."),
        ("sms", "Hey bro, are we meeting at 5pm for coffee?"),
        ("email", "Urgent: Your bank account is suspended. Click http://scam.example to verify."),
        ("email", "Hi team, please find attached the quarterly budget report for review."),
    ]
    model_map = {"sms": sms_model, "email": email_model}
    for kind, text in samples:
        prob = model_map[kind].predict_proba([text])[0][1]
        label = "SPAM" if prob >= 0.5 else "HAM"
        print(f"  [{kind.upper():5}] {label:4} ({prob*100:5.1f}% spam) -> {text[:60]}...")

    # Bundle into zip for easy download
    with zipfile.ZipFile(ZIP_PATH, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for file_path in sorted(OUTPUT_DIR.iterdir()):
            zf.write(file_path, arcname=f"models/{file_path.name}")

    print(f"\n[DONE] Saved all models to: {ZIP_PATH.resolve()}")
    print(f"       Size: {ZIP_PATH.stat().st_size / (1024 * 1024):.2f} MB")

    # Auto-download if running inside Google Colab
    if "google.colab" in sys.modules:
        from google.colab import files  # type: ignore

        print("[COLAB] Triggering download of spam_models.zip...")
        files.download(str(ZIP_PATH))


if __name__ == "__main__":
    main()
