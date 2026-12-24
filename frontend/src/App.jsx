import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Clock,
  Cpu,
  Download,
  Eye,
  Layers,
  Loader2,
  Mail,
  MessageSquare,
  RotateCcw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Zap,
} from "lucide-react";

const SAMPLES = [
  {
    label: "Spam SMS",
    kind: "spam",
    mode: "sms",
    text: "CONGRATULATIONS! You have WON a $1,000 Walmart gift card! Reply CLAIM to 87121 or call 0800123456 now. Limited time offer!",
  },
  {
    label: "Legit SMS",
    kind: "ham",
    mode: "sms",
    text: "Hey bro, I'll reach the cafe around 5:30 PM. Should I grab a coffee for you too?",
  },
  {
    label: "Phishing Email",
    kind: "spam",
    mode: "email",
    text: "URGENT: Your bank account has been suspended due to unusual login activity. Verify your password and OTP immediately at http://secure-verify-bank.example to avoid permanent closure.",
  },
  {
    label: "Work Email",
    kind: "ham",
    mode: "email",
    text: "Hi team, please find attached the Q3 project roadmap and budget notes for Thursday's review meeting. Let me know if you have any edits before noon.",
  },
];

const HISTORY_KEY = "shieldai_scan_history_v1";

const HIGHLIGHT_REGEX =
  /(https?:\/\/\S+|www\.\S+|\b(?:urgent|immediately|suspended|expire|limited\s+time|final\s+notice|last\s+chance|verify|password|login|bank|account|otp|pin|credit\s+card|cvv|click\s+here)\b|\b(?:win|winner|won|prize|free|cash|reward|jackpot|claim|bonus|congratulations)\b|\b[A-Z]{4,}\b)/gi;

function renderHighlightedText(input) {
  if (!input) return null;
  const parts = input.split(HIGHLIGHT_REGEX);
  return parts.map((part, idx) => {
    if (!part) return null;
    if (/^(https?:\/\/|www\.)/i.test(part)) {
      return (
        <mark key={idx} className="hl-url">
          {part}
        </mark>
      );
    }
    if (
      /^(urgent|immediately|suspended|expire|limited\s+time|final\s+notice|last\s+chance|verify|password|login|bank|account|otp|pin|credit\s+card|cvv|click\s+here)$/i.test(
        part
      )
    ) {
      return (
        <mark key={idx} className="hl-risk">
          {part}
        </mark>
      );
    }
    if (
      /^(win|winner|won|prize|free|cash|reward|jackpot|claim|bonus|congratulations)$/i.test(
        part
      ) ||
      /^[A-Z]{4,}$/.test(part)
    ) {
      return (
        <mark key={idx} className="hl-warn">
          {part}
        </mark>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function ThreatGauge({ spamProb, isSpam }) {
  const size = 118;
  const stroke = 10;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const pct = Math.max(0, Math.min(100, spamProb));
  const offset = circumference - (pct / 100) * circumference;
  const color = isSpam
    ? pct >= 85
      ? "#f43f5e"
      : "#f59e0b"
    : "#10b981";

  return (
    <div className="gauge-svg-wrap">
      <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }}>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="rgba(148,163,184,0.14)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          style={{
            transition: "stroke-dashoffset 0.7s cubic-bezier(0.22, 1, 0.36, 1)",
            filter: `drop-shadow(0 0 8px ${color}88)`,
          }}
        />
      </svg>
      <div className="gauge-center">
        <div className="gauge-pct mono" style={{ color }}>
          {pct.toFixed(0)}%
        </div>
        <div className="gauge-sub">Spam Risk</div>
      </div>
    </div>
  );
}

function loadHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState("scanner");
  const [mode, setMode] = useState("auto");
  const [text, setText] = useState("");
  const [scannedText, setScannedText] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

  const [batchText, setBatchText] = useState(
    [
      "FREE entry to win a brand new iPhone! Text WIN to 80808 now!",
      "Hi Sara, can we reschedule our dentist appointment to Monday?",
      "URGENT: Verify your PayPal account at http://paypal-check.example or it will be locked.",
      "Thanks for the meeting notes, I will send the updated slides shortly.",
      "CONGRATULATIONS! Claim your $500 bonus voucher before it expires tonight!",
    ].join("\n")
  );
  const [batchMode, setBatchMode] = useState("auto");
  const [batchFilter, setBatchFilter] = useState("all");
  const [batchLoading, setBatchLoading] = useState(false);
  const [batchResult, setBatchResult] = useState(null);
  const [batchError, setBatchError] = useState("");

  const [historyFilter, setHistoryFilter] = useState("all");
  const [historyQuery, setHistoryQuery] = useState("");

  const [metrics, setMetrics] = useState(null);
  const [health, setHealth] = useState(null);
  const [history, setHistory] = useState(loadHistory);

  useEffect(() => {
    async function bootstrap() {
      try {
        const [hRes, mRes] = await Promise.all([
          fetch("/api/health"),
          fetch("/api/metrics"),
        ]);
        if (hRes.ok) setHealth(await hRes.json());
        if (mRes.ok) setMetrics(await mRes.json());
      } catch {
        setHealth({ status: "offline" });
      }
    }
    bootstrap();
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(0, 50)));
    } catch {
      // ignore storage errors
    }
  }, [history]);

  const wordCount = useMemo(
    () => (text.trim() ? text.trim().split(/\s+/).length : 0),
    [text]
  );

  const historyStats = useMemo(() => {
    const spam = history.filter((h) => h.is_spam).length;
    return { total: history.length, spam, ham: history.length - spam };
  }, [history]);

  const filteredBatch = useMemo(() => {
    if (!batchResult) return [];
    if (batchFilter === "spam") return batchResult.results.filter((r) => r.is_spam);
    if (batchFilter === "ham") return batchResult.results.filter((r) => !r.is_spam);
    return batchResult.results;
  }, [batchResult, batchFilter]);

  const filteredHistory = useMemo(() => {
    return history.filter((item) => {
      if (historyFilter === "spam" && !item.is_spam) return false;
      if (historyFilter === "ham" && item.is_spam) return false;
      if (
        historyQuery.trim() &&
        !item.preview.toLowerCase().includes(historyQuery.trim().toLowerCase())
      ) {
        return false;
      }
      return true;
    });
  }, [history, historyFilter, historyQuery]);

  async function handleAnalyze(e) {
    e?.preventDefault();
    if (!text.trim()) {
      setError("Please enter an email or SMS message to analyze.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/predict", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, mode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Prediction failed");
      setResult(data);
      setScannedText(text.trim());
      setHistory((prev) => [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestamp: new Date().toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
          }),
          fullText: text.trim(),
          preview:
            text.trim().slice(0, 120) + (text.trim().length > 120 ? "..." : ""),
          ...data,
        },
        ...prev.slice(0, 49),
      ]);
    } catch (err) {
      setError(err.message || "Could not connect to the FastAPI backend.");
    } finally {
      setLoading(false);
    }
  }

  async function handleBatchScan() {
    const lines = batchText
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      setBatchError("Add at least one message per line.");
      return;
    }
    setBatchLoading(true);
    setBatchError("");
    try {
      const res = await fetch("/api/predict-batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: lines.slice(0, 50), mode: batchMode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Batch scan failed");
      setBatchResult(data);
      setBatchFilter("all");
    } catch (err) {
      setBatchError(err.message || "Batch request failed.");
    } finally {
      setBatchLoading(false);
    }
  }

  function exportBatchCSV() {
    if (!batchResult) return;
    const rows = [
      ["Index", "Verdict", "SpamProbability(%)", "Model", "Latency(ms)", "Message"],
      ...batchResult.results.map((r, i) => [
        i + 1,
        r.label,
        r.spam_probability.toFixed(2),
        r.model_used,
        r.latency_ms,
        `"${(r.text_preview || "").replace(/"/g, '""')}"`,
      ]),
    ];
    const blob = new Blob([rows.map((r) => r.join(",")).join("\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "shieldai_batch_results.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  function applySample(sample) {
    setMode(sample.mode);
    setText(sample.text);
    setError("");
  }

  const emailAcc = metrics?.models?.email?.best_metrics?.accuracy;
  const smsAcc = metrics?.models?.sms?.best_metrics?.accuracy;
  const unifiedRows = metrics?.models?.unified?.rows_total;
  const isOnline = health?.status === "ok";

  return (
    <div className="app-shell">
      {/* Sidebar */}
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon">
            <ShieldCheck size={23} />
          </div>
          <div>
            <h1>
              ShieldAI <span className="brand-tag">v1.0</span>
            </h1>
            <span className="brand-sub">Threat Intelligence Suite</span>
          </div>
        </div>

        <div>
          <div className="nav-section-label">Navigation</div>
          <nav className="nav-list">
            <button
              className={`nav-item ${activeTab === "scanner" ? "active" : ""}`}
              onClick={() => setActiveTab("scanner")}
            >
              <span className="nav-item-left">
                <Sparkles size={17} />
                Live Scanner
              </span>
            </button>

            <button
              className={`nav-item ${activeTab === "batch" ? "active" : ""}`}
              onClick={() => setActiveTab("batch")}
            >
              <span className="nav-item-left">
                <Layers size={17} />
                Batch Analyzer
              </span>
            </button>

            <button
              className={`nav-item ${activeTab === "metrics" ? "active" : ""}`}
              onClick={() => setActiveTab("metrics")}
            >
              <span className="nav-item-left">
                <BarChart3 size={17} />
                Model Metrics
              </span>
            </button>

            <button
              className={`nav-item ${activeTab === "history" ? "active" : ""}`}
              onClick={() => setActiveTab("history")}
            >
              <span className="nav-item-left">
                <Clock size={17} />
                Scan History
              </span>
              {history.length > 0 && (
                <span className="nav-badge">{history.length}</span>
              )}
            </button>
          </nav>
        </div>

        <div className="sidebar-stats">
          <div className="sidebar-stat-row">
            <span>Models Active</span>
            <strong className="mono">3 Pipelines</strong>
          </div>
          <div className="sidebar-stat-row">
            <span>Corpus Size</span>
            <strong className="mono">
              {unifiedRows ? unifiedRows.toLocaleString() : "206,872"}
            </strong>
          </div>
          <div className="sidebar-stat-row">
            <span>Avg Inference</span>
            <strong className="mono">&lt; 5 ms</strong>
          </div>
        </div>

        <div className={`sidebar-footer ${isOnline ? "" : "offline"}`}>
          <div className="status-row">
            <span className={`status-dot ${isOnline ? "" : "offline"}`} />
            {isOnline ? "Engine Online" : "Engine Offline"}
          </div>
          <div className="sidebar-meta">
            {isOnline
              ? "FastAPI connected · Email, SMS & Unified models ready."
              : "Start backend on port 8000 using ./start.sh"}
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="main">
        {/* Hero Header */}
        <header className="hero-bar">
          <div>
            <div className="hero-eyebrow">
              <Shield size={13} />
              AI-Powered Security Analysis
            </div>
            <h2>
              {activeTab === "scanner" && "Email & SMS Spam Command Center"}
              {activeTab === "batch" && "Bulk Threat Screening"}
              {activeTab === "metrics" && "Model Evaluation & Benchmarks"}
              {activeTab === "history" && "Audit & Scan History"}
            </h2>
            <p>
              {activeTab === "scanner" &&
                "Real-time TF-IDF + ML classification with risk gauge, token highlighting & phishing signals."}
              {activeTab === "batch" &&
                "Screen up to 50 emails or SMS messages at once and export structured CSV reports."}
              {activeTab === "metrics" &&
                "Side-by-side comparison of MultinomialNB, LogisticRegression, and CalibratedLinearSVC."}
              {activeTab === "history" &&
                "Browse, filter, search, and reopen previous scans saved in your browser."}
            </p>
          </div>
          <div className="hero-pills">
            <div className="pill-stat">
              <Cpu size={14} color="#38bdf8" />
              Trained on <strong>Colab</strong>
            </div>
            <div className="pill-stat">
              <Activity size={14} color="#10b981" />
              <strong>
                {unifiedRows ? unifiedRows.toLocaleString() : "206,872"}
              </strong>{" "}
              samples
            </div>
          </div>
        </header>

        {/* KPI Cards */}
        <section className="kpi-grid">
          <div className="kpi-card">
            <div className="kpi-top">
              <span>Email Accuracy</span>
              <div className="kpi-icon-box blue">
                <Mail size={16} />
              </div>
            </div>
            <div className="kpi-value mono">
              {emailAcc ? `${(emailAcc * 100).toFixed(2)}%` : "98.19%"}
            </div>
            <div className="kpi-sub">CalibratedLinearSVC · 201k emails</div>
          </div>

          <div className="kpi-card">
            <div className="kpi-top">
              <span>SMS Accuracy</span>
              <div className="kpi-icon-box purple">
                <MessageSquare size={16} />
              </div>
            </div>
            <div className="kpi-value mono">
              {smsAcc ? `${(smsAcc * 100).toFixed(2)}%` : "99.03%"}
            </div>
            <div className="kpi-sub">LogisticRegression · 5.1k texts</div>
          </div>

          <div className="kpi-card">
            <div className="kpi-top">
              <span>Session Scans</span>
              <div className="kpi-icon-box amber">
                <Zap size={16} />
              </div>
            </div>
            <div className="kpi-value mono">{historyStats.total}</div>
            <div className="kpi-sub">
              {historyStats.spam} flagged · {historyStats.ham} safe
            </div>
          </div>

          <div className="kpi-card">
            <div className="kpi-top">
              <span>Threat Rate</span>
              <div className="kpi-icon-box rose">
                <ShieldAlert size={16} />
              </div>
            </div>
            <div className="kpi-value mono">
              {historyStats.total
                ? `${((historyStats.spam / historyStats.total) * 100).toFixed(0)}%`
                : "0%"}
            </div>
            <div className="kpi-sub">Spam ratio across session</div>
          </div>
        </section>

        {/* TAB 1: LIVE SCANNER */}
        {activeTab === "scanner" && (
          <>
            <section className="analyzer-grid">
              <form className="card" onSubmit={handleAnalyze}>
                <div className="card-header">
                  <div>
                    <div className="card-title">
                      <Sparkles size={17} color="#38bdf8" />
                      Message Inspector
                    </div>
                    <div className="card-subtitle">
                      Select a specialized model or use Auto mode
                    </div>
                  </div>

                  <div className="mode-tabs" role="tablist">
                    {[
                      { id: "auto", label: "Auto", icon: Sparkles },
                      { id: "email", label: "Email", icon: Mail },
                      { id: "sms", label: "SMS", icon: MessageSquare },
                    ].map(({ id, label, icon: Icon }) => (
                      <button
                        key={id}
                        type="button"
                        className={`mode-tab ${mode === id ? "active" : ""}`}
                        onClick={() => setMode(id)}
                      >
                        <Icon size={14} />
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <textarea
                  className="message-input"
                  placeholder="Paste an email body or SMS text message here to run instant threat analysis..."
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />

                <div className="sample-row">
                  <span className="sample-label">Quick test:</span>
                  {SAMPLES.map((s) => (
                    <button
                      key={s.label}
                      type="button"
                      className="sample-chip"
                      onClick={() => applySample(s)}
                    >
                      <span className={`sample-dot ${s.kind}`} />
                      {s.label}
                    </button>
                  ))}
                </div>

                {error && <div className="error-box">{error}</div>}

                <div className="action-row">
                  <div className="input-meta mono">
                    {text.length} chars · {wordCount} words
                  </div>
                  <div className="btn-group">
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => {
                        setText("");
                        setResult(null);
                        setScannedText("");
                        setError("");
                      }}
                    >
                      <RotateCcw size={15} />
                      Reset
                    </button>
                    <button
                      type="submit"
                      className="btn btn-primary"
                      disabled={loading}
                    >
                      {loading ? (
                        <>
                          <Loader2 size={16} className="spin" />
                          Scanning...
                        </>
                      ) : (
                        <>
                          <ShieldCheck size={16} />
                          Analyze Threat
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </form>

              {/* Result Card */}
              <div className="card">
                <div className="card-header">
                  <div>
                    <div className="card-title">
                      <Activity size={17} color="#a855f7" />
                      Verdict &amp; Risk Gauge
                    </div>
                    <div className="card-subtitle">
                      Live classification score and model metadata
                    </div>
                  </div>
                </div>

                {!result ? (
                  <div className="result-empty">
                    <div className="result-empty-icon">
                      <ShieldCheck size={30} />
                    </div>
                    <p>
                      Ready to inspect. Paste a message or pick a{" "}
                      <strong>Quick test</strong> sample and click{" "}
                      <strong>Analyze Threat</strong>.
                    </p>
                  </div>
                ) : (
                  <div>
                    <div
                      className={`gauge-hero ${result.is_spam ? "spam" : "ham"}`}
                    >
                      <ThreatGauge
                        spamProb={result.spam_probability}
                        isSpam={result.is_spam}
                      />
                      <div className="verdict-info">
                        <div
                          className={`verdict-pill ${
                            result.is_spam ? "spam" : "ham"
                          }`}
                        >
                          {result.is_spam ? (
                            <AlertTriangle size={12} />
                          ) : (
                            <CheckCircle2 size={12} />
                          )}
                          {result.risk_level} risk
                        </div>
                        <div className="verdict-title">
                          {result.is_spam ? "Spam Detected" : "Safe Message"}
                        </div>
                        <div className="verdict-desc">
                          Model confidence is{" "}
                          <strong className="mono">
                            {result.confidence.toFixed(1)}%
                          </strong>{" "}
                          using the <strong>{result.model_used}</strong>{" "}
                          classifier.
                        </div>
                      </div>
                    </div>

                    <div className="prob-block">
                      <div className="prob-row">
                        <span>Spam Probability</span>
                        <strong className="mono">
                          {result.spam_probability.toFixed(2)}%
                        </strong>
                      </div>
                      <div className="prob-track">
                        <div
                          className="prob-fill spam"
                          style={{ width: `${result.spam_probability}%` }}
                        />
                      </div>
                    </div>

                    <div className="prob-block">
                      <div className="prob-row">
                        <span>Legitimate (Ham) Probability</span>
                        <strong className="mono">
                          {result.ham_probability.toFixed(2)}%
                        </strong>
                      </div>
                      <div className="prob-track">
                        <div
                          className="prob-fill ham"
                          style={{ width: `${result.ham_probability}%` }}
                        />
                      </div>
                    </div>

                    <div className="detail-grid">
                      <div className="detail-item">
                        <div className="detail-label">Pipeline</div>
                        <div
                          className="detail-value"
                          style={{ textTransform: "capitalize" }}
                        >
                          {result.model_used}
                        </div>
                      </div>
                      <div className="detail-item">
                        <div className="detail-label">Algorithm</div>
                        <div
                          className="detail-value"
                          style={{ fontSize: "0.75rem" }}
                        >
                          {result.model_algorithm}
                        </div>
                      </div>
                      <div className="detail-item">
                        <div className="detail-label">Latency</div>
                        <div className="detail-value mono">
                          {result.latency_ms} ms
                        </div>
                      </div>
                    </div>

                    <div className="signals-box">
                      <div className="signals-title">Detected Risk Signals</div>
                      <div className="signal-tags">
                        {result.signals.length > 0 ? (
                          result.signals.map((sig) => (
                            <span key={sig} className="signal-tag">
                              <AlertTriangle size={12} />
                              {sig}
                            </span>
                          ))
                        ) : (
                          <span className="signal-tag clean">
                            <CheckCircle2 size={12} />
                            No obvious phishing or spam triggers found
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* Token Highlight Preview */}
            {result && scannedText && (
              <section className="highlight-card">
                <div className="card-header" style={{ marginBottom: "10px" }}>
                  <div className="card-title" style={{ fontSize: "0.92rem" }}>
                    <Eye size={16} color="#38bdf8" />
                    Highlighted Message Analysis
                  </div>
                  <div className="sample-row" style={{ marginTop: 0 }}>
                    <span className="badge spam">Account / Urgency</span>
                    <span className="badge" style={{ background: "var(--warning-soft)", color: "var(--warning-bright)", border: "1px solid var(--warning-border)" }}>
                      Promo / Caps
                    </span>
                    <span className="badge neutral">URL / Link</span>
                  </div>
                </div>
                <div className="highlight-text">
                  {renderHighlightedText(scannedText)}
                </div>
              </section>
            )}
          </>
        )}

        {/* TAB 2: BATCH ANALYZER */}
        {activeTab === "batch" && (
          <section className="card">
            <div className="card-header">
              <div>
                <div className="card-title">
                  <Layers size={18} color="#38bdf8" />
                  Multi-Message Screening
                </div>
                <div className="card-subtitle">
                  Paste one message per line (max 50 messages per run)
                </div>
              </div>

              <div className="mode-tabs">
                {[
                  { id: "auto", label: "Auto" },
                  { id: "email", label: "Email" },
                  { id: "sms", label: "SMS" },
                ].map(({ id, label }) => (
                  <button
                    key={id}
                    type="button"
                    className={`mode-tab ${batchMode === id ? "active" : ""}`}
                    onClick={() => setBatchMode(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <textarea
              className="message-input"
              style={{ minHeight: "170px" }}
              value={batchText}
              onChange={(e) => setBatchText(e.target.value)}
              placeholder="Paste multiple messages, one per line..."
            />

            {batchError && <div className="error-box">{batchError}</div>}

            <div className="action-row">
              <div className="input-meta mono">
                {
                  batchText
                    .split("\n")
                    .map((l) => l.trim())
                    .filter(Boolean).length
                }{" "}
                messages queued
              </div>
              <div className="btn-group">
                {batchResult && (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={exportBatchCSV}
                  >
                    <Download size={15} />
                    Export CSV
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleBatchScan}
                  disabled={batchLoading}
                >
                  {batchLoading ? (
                    <>
                      <Loader2 size={16} className="spin" />
                      Screening...
                    </>
                  ) : (
                    <>
                      <Zap size={16} />
                      Run Batch Scan
                    </>
                  )}
                </button>
              </div>
            </div>

            {batchResult && (
              <>
                <div className="dist-bar-wrap">
                  <div className="prob-row">
                    <span>
                      Distribution ({batchResult.spam_count} spam ·{" "}
                      {batchResult.ham_count} safe)
                    </span>
                    <strong className="mono">
                      {((batchResult.spam_count / batchResult.total) * 100).toFixed(
                        0
                      )}
                      % Spam
                    </strong>
                  </div>
                  <div className="dist-bar">
                    <div
                      className="dist-seg-spam"
                      style={{
                        width: `${
                          (batchResult.spam_count / batchResult.total) * 100
                        }%`,
                      }}
                    />
                    <div
                      className="dist-seg-ham"
                      style={{
                        width: `${
                          (batchResult.ham_count / batchResult.total) * 100
                        }%`,
                      }}
                    />
                  </div>
                </div>

                <div className="toolbar">
                  <div className="filter-pills">
                    {[
                      { id: "all", label: `All (${batchResult.total})` },
                      { id: "spam", label: `Spam (${batchResult.spam_count})` },
                      { id: "ham", label: `Safe (${batchResult.ham_count})` },
                    ].map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        className={`filter-pill ${
                          batchFilter === f.id ? "active" : ""
                        }`}
                        onClick={() => setBatchFilter(f.id)}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Message Preview</th>
                        <th>Verdict</th>
                        <th>Spam Risk</th>
                        <th>Latency</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredBatch.map((r, i) => (
                        <tr key={i}>
                          <td className="mono">{i + 1}</td>
                          <td style={{ color: "var(--text)" }}>
                            {r.text_preview}
                          </td>
                          <td>
                            <span
                              className={`badge ${r.is_spam ? "spam" : "ham"}`}
                            >
                              {r.label}
                            </span>
                          </td>
                          <td className="mono" style={{ minWidth: "130px" }}>
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: "8px",
                              }}
                            >
                              <div
                                className="mini-bar-track"
                                style={{ flex: 1 }}
                              >
                                <div
                                  className="mini-bar-fill"
                                  style={{
                                    width: `${r.spam_probability}%`,
                                    background: r.is_spam
                                      ? "linear-gradient(90deg,#f59e0b,#f43f5e)"
                                      : "linear-gradient(90deg,#10b981,#38bdf8)",
                                  }}
                                />
                              </div>
                              <span>{r.spam_probability.toFixed(1)}%</span>
                            </div>
                          </td>
                          <td className="mono">{r.latency_ms} ms</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        )}

        {/* TAB 3: MODEL METRICS */}
        {activeTab === "metrics" && (
          <>
            {!metrics ? (
              <div className="card">
                <div className="result-empty">
                  <Loader2 size={24} className="spin" />
                  <p>Loading metrics from backend...</p>
                </div>
              </div>
            ) : (
              <>
                <section className="models-grid">
                  {Object.entries(metrics.models).map(([key, info]) => {
                    const m = info.best_metrics;
                    const [[tn, fp], [fn, tp]] = m.confusion_matrix;
                    const total = tn + fp + fn + tp;
                    return (
                      <div key={key} className="model-card">
                        <div className="model-card-head">
                          <div>
                            <h3>{key} Model</h3>
                            <div className="algo">{info.best_model}</div>
                          </div>
                          <span className="badge neutral mono">
                            {(m.accuracy * 100).toFixed(2)}%
                          </span>
                        </div>

                        <div className="mini-bar-group">
                          {[
                            { label: "Accuracy", val: m.accuracy, color: "#38bdf8" },
                            { label: "Precision", val: m.precision, color: "#818cf8" },
                            { label: "Recall", val: m.recall, color: "#a855f7" },
                            { label: "F1-Score", val: m.f1, color: "#10b981" },
                            { label: "ROC-AUC", val: m.roc_auc, color: "#f59e0b" },
                          ].map((metric) => (
                            <div key={metric.label} className="mini-bar-row">
                              <div className="mini-bar-head">
                                <span>{metric.label}</span>
                                <strong className="mono">
                                  {(metric.val * 100).toFixed(2)}%
                                </strong>
                              </div>
                              <div className="mini-bar-track">
                                <div
                                  className="mini-bar-fill"
                                  style={{
                                    width: `${metric.val * 100}%`,
                                    background: metric.color,
                                  }}
                                />
                              </div>
                            </div>
                          ))}
                        </div>

                        <div
                          style={{
                            fontSize: "0.7rem",
                            color: "var(--text-muted)",
                            marginTop: "16px",
                            textTransform: "uppercase",
                            letterSpacing: "0.06em",
                            fontWeight: 700,
                          }}
                        >
                          Confusion Matrix ({total.toLocaleString()} test rows)
                        </div>
                        <div className="cm-grid">
                          <div className="cm-cell good">
                            <div className="cm-num mono">
                              {tn.toLocaleString()}
                            </div>
                            <div className="cm-pct mono">
                              {((tn / total) * 100).toFixed(1)}%
                            </div>
                            <div className="cm-label">True Ham</div>
                          </div>
                          <div className="cm-cell bad">
                            <div className="cm-num mono">
                              {fp.toLocaleString()}
                            </div>
                            <div className="cm-pct mono">
                              {((fp / total) * 100).toFixed(2)}%
                            </div>
                            <div className="cm-label">False Spam</div>
                          </div>
                          <div className="cm-cell bad">
                            <div className="cm-num mono">
                              {fn.toLocaleString()}
                            </div>
                            <div className="cm-pct mono">
                              {((fn / total) * 100).toFixed(2)}%
                            </div>
                            <div className="cm-label">Missed Spam</div>
                          </div>
                          <div className="cm-cell good">
                            <div className="cm-num mono">
                              {tp.toLocaleString()}
                            </div>
                            <div className="cm-pct mono">
                              {((tp / total) * 100).toFixed(1)}%
                            </div>
                            <div className="cm-label">True Spam</div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </section>

                {/* Dataset Balance Visualization */}
                <section className="chart-grid">
                  {Object.entries(metrics.models).map(([key, info]) => {
                    const hamPct = (info.ham_count / info.rows_total) * 100;
                    const spamPct = (info.spam_count / info.rows_total) * 100;
                    return (
                      <div key={key} className="card" style={{ padding: "18px 20px" }}>
                        <div className="card-title" style={{ textTransform: "capitalize", fontSize: "0.94rem" }}>
                          {key} Class Balance
                        </div>
                        <div className="card-subtitle mono">
                          {info.rows_total.toLocaleString()} unique rows
                        </div>
                        <div className="dist-bar-wrap" style={{ marginBottom: "10px" }}>
                          <div className="dist-bar">
                            <div className="dist-seg-ham" style={{ width: `${hamPct}%` }} />
                            <div className="dist-seg-spam" style={{ width: `${spamPct}%` }} />
                          </div>
                        </div>
                        <div className="prob-row" style={{ marginBottom: 0 }}>
                          <span>
                            Ham: <strong className="mono">{hamPct.toFixed(1)}%</strong> ({info.ham_count.toLocaleString()})
                          </span>
                          <span>
                            Spam: <strong className="mono">{spamPct.toFixed(1)}%</strong> ({info.spam_count.toLocaleString()})
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </section>

                <section className="card">
                  <div className="card-header">
                    <div>
                      <div className="card-title">
                        Algorithm Benchmark Comparison
                      </div>
                      <div className="card-subtitle">
                        Trained on Google Colab (scikit-learn{" "}
                        {metrics.environment.sklearn})
                      </div>
                    </div>
                  </div>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Dataset</th>
                          <th>Algorithm</th>
                          <th>Accuracy</th>
                          <th>Precision</th>
                          <th>Recall</th>
                          <th>F1-Score</th>
                          <th>ROC-AUC</th>
                        </tr>
                      </thead>
                      <tbody>
                        {Object.entries(metrics.models).flatMap(([ds, info]) =>
                          Object.entries(info.all_models).map(([algo, mm]) => (
                            <tr key={`${ds}-${algo}`}>
                              <td
                                style={{
                                  textTransform: "capitalize",
                                  color: "var(--text)",
                                  fontWeight: 700,
                                }}
                              >
                                {ds}
                              </td>
                              <td>
                                {algo}{" "}
                                {algo === info.best_model && (
                                  <span
                                    className="badge ham"
                                    style={{ marginLeft: "6px" }}
                                  >
                                    Winner
                                  </span>
                                )}
                              </td>
                              <td className="mono">
                                {(mm.accuracy * 100).toFixed(2)}%
                              </td>
                              <td className="mono">
                                {(mm.precision * 100).toFixed(2)}%
                              </td>
                              <td className="mono">
                                {(mm.recall * 100).toFixed(2)}%
                              </td>
                              <td className="mono">
                                {(mm.f1 * 100).toFixed(2)}%
                              </td>
                              <td className="mono">
                                {(mm.roc_auc * 100).toFixed(2)}%
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>
              </>
            )}
          </>
        )}

        {/* TAB 4: SCAN HISTORY */}
        {activeTab === "history" && (
          <section className="card">
            <div className="card-header">
              <div>
                <div className="card-title">
                  <Clock size={18} color="#38bdf8" />
                  Scan History
                </div>
                <div className="card-subtitle">
                  Click any row to reopen it in the Live Scanner
                </div>
              </div>
              {history.length > 0 && (
                <button
                  type="button"
                  className="btn btn-danger-ghost"
                  onClick={() => setHistory([])}
                >
                  <Trash2 size={14} />
                  Clear All
                </button>
              )}
            </div>

            {history.length > 0 && (
              <div className="toolbar">
                <div className="filter-pills">
                  {[
                    { id: "all", label: `All (${historyStats.total})` },
                    { id: "spam", label: `Spam (${historyStats.spam})` },
                    { id: "ham", label: `Safe (${historyStats.ham})` },
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      className={`filter-pill ${
                        historyFilter === f.id ? "active" : ""
                      }`}
                      onClick={() => setHistoryFilter(f.id)}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
                <div className="search-wrap">
                  <Search size={14} className="search-icon" />
                  <input
                    className="search-input"
                    placeholder="Search scanned text..."
                    value={historyQuery}
                    onChange={(e) => setHistoryQuery(e.target.value)}
                  />
                </div>
              </div>
            )}

            {filteredHistory.length === 0 ? (
              <div className="result-empty">
                <Clock size={28} />
                <p>
                  {history.length === 0
                    ? "No scans yet. Analyze a message in the Live Scanner tab."
                    : "No scans match your current filter."}
                </p>
              </div>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th>Message Preview</th>
                      <th>Model</th>
                      <th>Verdict</th>
                      <th>Confidence</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredHistory.map((item) => (
                      <tr
                        key={item.id}
                        className="clickable-row"
                        onClick={() => {
                          setText(item.fullText || item.preview);
                          setMode(item.mode_requested || "auto");
                          setResult(item);
                          setScannedText(item.fullText || item.preview);
                          setActiveTab("scanner");
                        }}
                      >
                        <td className="mono">{item.timestamp}</td>
                        <td style={{ color: "var(--text)" }}>{item.preview}</td>
                        <td style={{ textTransform: "capitalize" }}>
                          {item.model_used}
                        </td>
                        <td>
                          <span
                            className={`badge ${item.is_spam ? "spam" : "ham"}`}
                          >
                            {item.label}
                          </span>
                        </td>
                        <td className="mono">{item.confidence.toFixed(1)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
