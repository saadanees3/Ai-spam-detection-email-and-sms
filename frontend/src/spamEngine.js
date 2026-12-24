/**
 * Pure JavaScript inference engine for ShieldAI.
 * Replicates the exact scikit-learn TF-IDF (ngram 1..2, sublinear_tf, l2 norm)
 * + LogisticRegression / CalibratedLinearSVC math directly in the browser.
 * Zero backend required — works on GitHub Pages, HF Static Spaces, Vercel, Netlify.
 */

const SIGNAL_PATTERNS = [
  ["Contains URL / link", /(https?:\/\/|www\.)/i],
  [
    "Urgency wording",
    /\b(urgent|immediately|act now|suspended|expire|limited time|final notice|last chance)\b/i,
  ],
  [
    "Money / prize lure",
    /\b(win|winner|won|prize|free|cash|reward|jackpot|claim|bonus|\$|£|usd|rs\.?)\b/i,
  ],
  [
    "Account / OTP request",
    /\b(verify|password|login|bank|account|otp|pin|credit card|cvv|click here)\b/i,
  ],
  ["Phone / shortcode CTA", /\b(call|txt|text|reply|sms)\b.*\b\d{4,}\b/i],
  ["Excessive uppercase", /\b[A-Z]{4,}\b/],
];

// Matches Python's `re.sub` sequence in train_colab.py / backend/main.py
export function cleanText(text) {
  if (typeof text !== "string") return "";
  let s = text.toLowerCase();
  s = s.replace(/http\S+|www\.\S+/g, " URLTOKEN ");
  s = s.replace(/\S+@\S+/g, " EMAILTOKEN ");
  s = s.replace(/\b\d{4,}\b/g, " NUMTOKEN ");
  s = s.replace(/\s+/g, " ").trim();
  return s;
}

// Matches sklearn's default token_pattern: (?u)\b\w\w+\b
function tokenize(text) {
  const matches = text.match(/[\p{L}\p{N}_]{2,}/gu);
  return matches || [];
}

function extractSignals(text) {
  const found = [];
  for (const [label, regex] of SIGNAL_PATTERNS) {
    if (regex.test(text)) found.push(label);
  }
  return found;
}

function getRiskLevel(spamProb) {
  if (spamProb >= 0.85) return "high";
  if (spamProb >= 0.5) return "medium";
  if (spamProb >= 0.25) return "low";
  return "safe";
}

function sigmoid(x) {
  if (x >= 0) {
    const z = Math.exp(-x);
    return 1 / (1 + z);
  }
  const z = Math.exp(x);
  return z / (1 + z);
}

// Cache loaded models & vocab lookup maps in memory
const modelCache = new Map();
let metadataCache = null;

export async function loadMetadata() {
  if (metadataCache) return metadataCache;
  const res = await fetch("./models/metadata.json");
  if (!res.ok) throw new Error("Failed to load model metadata");
  metadataCache = await res.json();
  return metadataCache;
}

async function loadModel(key) {
  if (modelCache.has(key)) return modelCache.get(key);
  const res = await fetch(`./models/${key}.json`);
  if (!res.ok) throw new Error(`Failed to load ${key} model`);
  const data = await res.json();
  // Build fast Map(term -> index) once per model
  const vocab = new Map();
  for (let i = 0; i < data.terms.length; i++) {
    vocab.set(data.terms[i], i);
  }
  const entry = { ...data, vocab };
  modelCache.set(key, entry);
  return entry;
}

export async function predictLocal(text, mode = "auto") {
  const cleanedInput = (text || "").trim();
  if (!cleanedInput) throw new Error("Message text cannot be empty.");

  const modelKey = mode === "email" || mode === "sms" ? mode : "unified";
  const model = await loadModel(modelKey);

  const t0 = performance.now();

  // Note: cleanText returns uppercase URLTOKEN/EMAILTOKEN/NUMTOKEN just like Python;
  // sklearn TfidfVectorizer(lowercase=True) lowercases after preprocessor.
  const normalized = cleanText(cleanedInput).toLowerCase();
  const tokens = tokenize(normalized);

  // Build unigram + bigram term counts (matching ngram_range=(1, 2))
  const counts = new Map();
  const addTerm = (term) => {
    const idx = model.vocab.get(term);
    if (idx !== undefined) {
      counts.set(idx, (counts.get(idx) || 0) + 1);
    }
  };

  for (let i = 0; i < tokens.length; i++) {
    addTerm(tokens[i]);
    if (i + 1 < tokens.length) {
      addTerm(`${tokens[i]} ${tokens[i + 1]}`);
    }
  }

  // Compute sublinear TF-IDF with L2 normalization
  let normSq = 0;
  const tfidf = new Map();
  for (const [idx, count] of counts.entries()) {
    const w = (1 + Math.log(count)) * model.idf[idx];
    tfidf.set(idx, w);
    normSq += w * w;
  }

  const norm = normSq > 0 ? Math.sqrt(normSq) : 1;
  let spamProb = 0.5;

  if (model.type === "logistic_regression") {
    let score = model.intercept;
    for (const [idx, w] of tfidf.entries()) {
      score += (w / norm) * model.coef[idx];
    }
    spamProb = sigmoid(score);
  } else {
    // CalibratedClassifierCV with _SigmoidCalibration:
    // sklearn formula: 1 / (1 + exp(a * df + b))
    let totalProb = 0;
    for (const fold of model.folds) {
      let df = fold.intercept;
      for (const [idx, w] of tfidf.entries()) {
        df += (w / norm) * fold.coef[idx];
      }
      totalProb += sigmoid(-(fold.a * df + fold.b));
    }
    spamProb = totalProb / model.folds.length;
  }

  const latencyMs = Number((performance.now() - t0).toFixed(2));
  const hamProb = 1 - spamProb;
  const isSpam = spamProb >= 0.5;

  return {
    label: isSpam ? "SPAM" : "HAM",
    is_spam: isSpam,
    confidence: Number(((isSpam ? spamProb : hamProb) * 100).toFixed(2)),
    spam_probability: Number((spamProb * 100).toFixed(2)),
    ham_probability: Number((hamProb * 100).toFixed(2)),
    risk_level: getRiskLevel(spamProb),
    mode_requested: mode,
    model_used: modelKey,
    model_algorithm: model.algorithm,
    signals: extractSignals(cleanedInput),
    stats: {
      characters: cleanedInput.length,
      words: cleanedInput.split(/\s+/).length,
      cleaned_preview: cleanText(cleanedInput).slice(0, 180),
    },
    latency_ms: latencyMs,
  };
}

export async function predictBatchLocal(items, mode = "auto") {
  const results = [];
  for (const raw of items) {
    const txt = (raw || "").trim();
    if (!txt) continue;
    const res = await predictLocal(txt, mode);
    results.push({
      ...res,
      text_preview: txt.length > 140 ? `${txt.slice(0, 140)}...` : txt,
    });
  }
  const spamCount = results.filter((r) => r.is_spam).length;
  return {
    mode,
    total: results.length,
    spam_count: spamCount,
    ham_count: results.length - spamCount,
    results,
  };
}
