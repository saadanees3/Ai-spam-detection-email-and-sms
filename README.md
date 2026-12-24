---
title: ShieldAI Spam Detector
emoji: 🛡️
colorFrom: blue
colorTo: purple
sdk: static
app_file: frontend/dist/index.html
---

# ShieldAI — AI Email & SMS Spam Detection Dashboard

Full-stack AI spam detection web application powered by **FastAPI**, **scikit-learn**, and a **React (Vite)** threat-intelligence dashboard.

Trained on Google Colab across **206,872+ unique messages** (201,712 emails + 5,160 SMS).

## Model Performance

| Mode | Best Algorithm | Test Rows | Accuracy | Precision | Recall | F1-Score | ROC-AUC |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| **Email** | `CalibratedLinearSVC` | 40,343 | **98.19%** | 97.87% | 98.24% | **98.06%** | 99.77% |
| **SMS** | `LogisticRegression` | 1,032 | **99.03%** | 96.83% | 95.31% | **96.06%** | 99.83% |
| **Unified (Auto)** | `CalibratedLinearSVC` | 41,375 | **97.64%** | 97.14% | 97.69% | **97.42%** | 99.69% |

## Features
- **Live Scanner:** Real-time spam/ham prediction for Email, SMS, or Auto (Unified) mode with an animated circular risk gauge and inline highlighted risk keywords.
- **Batch Analyzer:** Scan up to 50 messages at once, view the Spam/Safe distribution bar, filter results, and export CSV reports.
- **Model Metrics:** Side-by-side comparison of `MultinomialNB`, `LogisticRegression`, and `CalibratedLinearSVC`, class balance bars, and confusion matrix heatmaps.
- **Scan History:** Searchable, filterable browser-persisted history; click any row to reopen it in the Live Scanner.

## Project Structure
```text
├── backend/
│   ├── main.py              # FastAPI server + static SPA hosting
│   └── requirements.txt
├── frontend/
│   ├── index.html
│   ├── package.json
│   ├── vite.config.js
│   └── src/
│       ├── App.jsx
│       ├── index.css
│       └── main.jsx
├── models/
│   ├── email_spam_model.joblib
│   ├── sms_spam_model.joblib
│   ├── unified_spam_model.joblib
│   └── metadata.json
├── train_colab.py           # Training & benchmarking script for Google Colab
├── render.yaml              # One-click Render deployment config
└── start.sh                 # Run backend + frontend locally
```

## Run Locally
```bash
./start.sh
```
- Frontend: http://localhost:5173
- Backend API: http://127.0.0.1:8000 (Docs: `/docs`)

## Deploy Live (Render — Free Tier)
1. Push this repository to GitHub.
2. Go to [render.com](https://render.com) → **New +** → **Blueprint** (or **Web Service**).
3. Connect your GitHub repository — Render automatically reads `render.yaml`, builds the React frontend, installs Python dependencies, and launches both UI and API on a single live HTTPS URL.
