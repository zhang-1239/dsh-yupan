/**
 * Local SQLite store for the forecast journal.
 *
 * Raw K-line bars live in `bars`, keyed by (symbol, date), so a canvas only
 * ever reads the slice it needs. Predictions, comparisons and settings live in
 * their own tables; a prediction points at the dataset it was drawn from.
 */
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const SCHEMA_VERSION = 1

const SCHEMA = `
CREATE TABLE IF NOT EXISTS datasets (
  id TEXT PRIMARY KEY,
  symbol TEXT NOT NULL,
  name TEXT,
  source TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  bar_count INTEGER NOT NULL DEFAULT 0,
  keep_original INTEGER NOT NULL DEFAULT 0,
  original_name TEXT,
  note TEXT
);
CREATE INDEX IF NOT EXISTS idx_datasets_symbol ON datasets(symbol, created_at DESC);

CREATE TABLE IF NOT EXISTS bars (
  symbol TEXT NOT NULL,
  date TEXT NOT NULL,
  open REAL NOT NULL,
  high REAL NOT NULL,
  low REAL NOT NULL,
  close REAL NOT NULL,
  volume REAL,
  dataset_id TEXT NOT NULL,
  PRIMARY KEY (symbol, date)
);
CREATE INDEX IF NOT EXISTS idx_bars_symbol_date ON bars(symbol, date);
CREATE INDEX IF NOT EXISTS idx_bars_dataset ON bars(dataset_id);

CREATE TABLE IF NOT EXISTS predictions (
  id TEXT PRIMARY KEY,
  symbol TEXT NOT NULL,
  mode TEXT NOT NULL,
  horizon INTEGER NOT NULL,
  reason TEXT,
  status TEXT NOT NULL,
  dataset_id TEXT NOT NULL,
  context_start TEXT,
  context_end TEXT,
  target_start TEXT,
  target_end TEXT,
  created_at INTEGER NOT NULL,
  due_at TEXT,
  revealed_at INTEGER,
  completed_at INTEGER,
  predicted_json TEXT NOT NULL,
  actual_json TEXT,
  meta_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_predictions_status ON predictions(status, due_at);
CREATE INDEX IF NOT EXISTS idx_predictions_created ON predictions(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_predictions_symbol ON predictions(symbol, created_at DESC);

CREATE TABLE IF NOT EXISTS comparisons (
  prediction_id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  direction_json TEXT NOT NULL,
  magnitude_json TEXT NOT NULL,
  tags_json TEXT NOT NULL,
  summary_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS originals (
  dataset_id TEXT PRIMARY KEY,
  filename TEXT,
  mime TEXT,
  data BLOB NOT NULL,
  created_at INTEGER NOT NULL
);
`

const DEFAULT_SETTINGS = {
  networkAssist: false,
  ocrEndpoint: '',
  ocrModel: '',
  ocrKey: '',
  keepOriginals: false,
}

function parseJson(text, fallback) {
  if (typeof text !== 'string' || text === '') return fallback
  try {
    return JSON.parse(text)
  } catch {
    return fallback
  }
}

function predicate(value) {
  return value === true || value === 1 || value === '1'
}

export function openStore(file) {
  mkdirSync(dirname(file), { recursive: true })
  const db = new DatabaseSync(file, { timeout: 5000 })
  db.exec('PRAGMA journal_mode = WAL')
  db.exec('PRAGMA synchronous = NORMAL')
  db.exec('PRAGMA foreign_keys = ON')
  const current = Number(db.prepare('PRAGMA user_version').get().user_version ?? 0)
  if (current < SCHEMA_VERSION) {
    db.exec(SCHEMA)
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`)
  }
  return new Store(db)
}

export class Store {
  constructor(db) {
    this.db = db
    this.q = {
      listDatasets: db.prepare('SELECT * FROM datasets ORDER BY created_at DESC'),
      getDataset: db.prepare('SELECT * FROM datasets WHERE id = ?'),
      insertDataset: db.prepare(`INSERT INTO datasets
        (id, symbol, name, source, created_at, start_date, end_date, bar_count, keep_original, original_name, note)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
      updateDataset: db.prepare(`UPDATE datasets SET name = ?, start_date = ?, end_date = ?,
        bar_count = ?, keep_original = ?, original_name = ?, note = ? WHERE id = ?`),
      deleteDataset: db.prepare('DELETE FROM datasets WHERE id = ?'),
      datasetBars: db.prepare('SELECT * FROM bars WHERE dataset_id = ? ORDER BY date ASC LIMIT ? OFFSET ?'),
      allDatasetBars: db.prepare('SELECT * FROM bars WHERE dataset_id = ? ORDER BY date ASC'),
      datasetCount: db.prepare('SELECT COUNT(*) AS n, MIN(date) AS start_date, MAX(date) AS end_date FROM bars WHERE dataset_id = ?'),
      allDatasetStats: db.prepare('SELECT dataset_id, COUNT(*) AS n, MIN(date) AS start_date, MAX(date) AS end_date FROM bars GROUP BY dataset_id'),
      symbols: db.prepare(`SELECT symbol, COUNT(*) AS bars, MIN(date) AS start_date, MAX(date) AS end_date
        FROM bars GROUP BY symbol ORDER BY symbol ASC`),
      barsAsc: db.prepare('SELECT * FROM bars WHERE symbol = ? AND date >= ? AND date <= ? ORDER BY date ASC LIMIT ?'),
      barsDesc: db.prepare('SELECT * FROM bars WHERE symbol = ? AND date >= ? AND date <= ? ORDER BY date DESC LIMIT ?'),
      barAt: db.prepare('SELECT * FROM bars WHERE symbol = ? AND date = ?'),
      deleteBarsRange: db.prepare('DELETE FROM bars WHERE symbol = ? AND date >= ? AND date <= ?'),
      deleteBarsSymbol: db.prepare('DELETE FROM bars WHERE symbol = ?'),
      deleteBarsAll: db.prepare('DELETE FROM bars'),
      insertBar: db.prepare(`INSERT INTO bars (symbol, date, open, high, low, close, volume, dataset_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(symbol, date) DO NOTHING`),
      upsertBar: db.prepare(`INSERT INTO bars (symbol, date, open, high, low, close, volume, dataset_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(symbol, date) DO UPDATE SET
          open = excluded.open, high = excluded.high, low = excluded.low,
          close = excluded.close, volume = excluded.volume, dataset_id = excluded.dataset_id`),
      listPredictions: db.prepare(`SELECT p.*, c.direction_json, c.magnitude_json, c.tags_json, c.summary_json,
          d.name AS dataset_name, d.source AS dataset_source
        FROM predictions p
        LEFT JOIN comparisons c ON c.prediction_id = p.id
        LEFT JOIN datasets d ON d.id = p.dataset_id
        ORDER BY p.created_at DESC LIMIT ?`),
      getPrediction: db.prepare('SELECT * FROM predictions WHERE id = ?'),
      allPredictions: db.prepare('SELECT * FROM predictions ORDER BY created_at DESC'),
      insertPrediction: db.prepare(`INSERT INTO predictions
        (id, symbol, mode, horizon, reason, status, dataset_id, context_start, context_end,
         target_start, target_end, created_at, due_at, revealed_at, completed_at,
         predicted_json, actual_json, meta_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
      updatePrediction: db.prepare(`UPDATE predictions SET symbol = ?, reason = ?, status = ?, horizon = ?,
        target_start = ?, target_end = ?, due_at = ?,
        revealed_at = ?, completed_at = ?, predicted_json = ?, actual_json = ?, meta_json = ? WHERE id = ?`),
      deletePrediction: db.prepare('DELETE FROM predictions WHERE id = ?'),
      deleteComparison: db.prepare('DELETE FROM comparisons WHERE prediction_id = ?'),
      refreshDue: db.prepare(`UPDATE predictions SET status = 'due'
        WHERE status = 'awaiting' AND target_end IS NOT NULL AND target_end <= ?`),
      duePredictions: db.prepare(`SELECT id, symbol, created_at, target_end FROM predictions
        WHERE status = 'due' ORDER BY target_end ASC, created_at ASC LIMIT ?`),
      getComparison: db.prepare('SELECT * FROM comparisons WHERE prediction_id = ?'),
      saveComparison: db.prepare(`INSERT INTO comparisons
        (prediction_id, created_at, direction_json, magnitude_json, tags_json, summary_json)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(prediction_id) DO UPDATE SET created_at = excluded.created_at,
          direction_json = excluded.direction_json, magnitude_json = excluded.magnitude_json,
          tags_json = excluded.tags_json, summary_json = excluded.summary_json`),
      listComparisons: db.prepare(`SELECT c.*, p.symbol, p.mode, p.horizon, p.completed_at,
          p.predicted_json, p.actual_json
        FROM comparisons c JOIN predictions p ON p.id = c.prediction_id
        ORDER BY c.created_at DESC`),
      settings: db.prepare('SELECT key, value FROM settings'),
      putSetting: db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'),
      counts: db.prepare('SELECT status, COUNT(*) AS n FROM predictions GROUP BY status'),
      barCount: db.prepare('SELECT COUNT(*) AS n FROM bars'),
      datasetCount: db.prepare('SELECT COUNT(*) AS n FROM datasets'),
      putOriginal: db.prepare(`INSERT INTO originals (dataset_id, filename, mime, data, created_at)
        VALUES (?, ?, ?, ?, ?) ON CONFLICT(dataset_id) DO UPDATE SET filename = excluded.filename,
          mime = excluded.mime, data = excluded.data, created_at = excluded.created_at`),
      getOriginal: db.prepare('SELECT * FROM originals WHERE dataset_id = ?'),
      deleteOriginal: db.prepare('DELETE FROM originals WHERE dataset_id = ?'),
    }
  }

  close() {
    try {
      this.db.close()
    } catch {
      // already closed
    }
  }

  /* ------------------------------------------------------------- datasets */

  datasets() {
    return this.q.listDatasets.all().map(mapDataset)
  }

  dataset(id) {
    const row = this.q.getDataset.get(id)
    return row === undefined ? undefined : mapDataset(row)
  }

  createDataset(dataset) {
    this.q.insertDataset.run(
      dataset.id, dataset.symbol, dataset.name ?? null, dataset.source,
      dataset.createdAt, dataset.startDate, dataset.endDate, dataset.barCount ?? 0,
      dataset.keepOriginal ? 1 : 0, dataset.originalName ?? null, dataset.note ?? null,
    )
  }

  deleteDataset(id) {
    this.q.deleteDataset.run(id)
    this.q.deleteOriginal.run(id)
  }

  datasetBars(id, limit = 60, offset = 0) {
    return this.q.datasetBars.all(id, limit, offset).map(mapBar)
  }

  allDatasetBars(id) {
    return this.q.allDatasetBars.all(id).map(mapBar)
  }

  datasetCount(id) {
    return this.q.datasetCount.get(id)
  }

  symbols() {
    return this.q.symbols.all().map((row) => ({
      symbol: row.symbol,
      bars: Number(row.bars),
      startDate: row.start_date,
      endDate: row.end_date,
    }))
  }

  /* ----------------------------------------------------------------- bars */

  bars(symbol, { from = '0000-01-01', to = '9999-12-31', limit = 200, order = 'asc' } = {}) {
    const safeLimit = Math.max(1, Math.min(1000, Number(limit) || 200))
    const rows = order === 'desc'
      ? this.q.barsDesc.all(symbol, from, to, safeLimit)
      : this.q.barsAsc.all(symbol, from, to, safeLimit)
    return rows.map(mapBar)
  }

  barAt(symbol, date) {
    const row = this.q.barAt.get(symbol, date)
    return row === undefined ? undefined : mapBar(row)
  }

  insertBars(rows, mode) {
    const statement = mode === 'overwrite' ? this.q.upsertBar : this.q.insertBar
    let changed = 0
    let skipped = 0
    this.db.exec('BEGIN IMMEDIATE')
    try {
      for (const bar of rows) {
        const result = statement.run(
          bar.symbol, bar.date, bar.open, bar.high, bar.low, bar.close,
          bar.volume ?? null, bar.datasetId,
        )
        if (Number(result.changes) > 0) changed += 1
        else skipped += 1
      }
      this.db.exec('COMMIT')
    } catch (error) {
      try { this.db.exec('ROLLBACK') } catch { /* ignore */ }
      throw error
    }
    return { changed, skipped }
  }

  refreshDatasetStats(ids) {
    const wanted = ids === undefined ? undefined : new Set(ids)
    const seen = new Set()
    for (const row of this.q.allDatasetStats.all()) {
      const datasetId = row.dataset_id
      seen.add(datasetId)
      if (wanted !== undefined && !wanted.has(datasetId)) continue
      const current = this.q.getDataset.get(datasetId)
      if (current === undefined) continue
      this.q.updateDataset.run(
        current.name, row.start_date, row.end_date, Number(row.n),
        current.keep_original, current.original_name, current.note, datasetId,
      )
    }
    for (const dataset of this.datasets()) {
      if (seen.has(dataset.id)) continue
      if (wanted !== undefined && !wanted.has(dataset.id)) continue
      this.q.deleteDataset.run(dataset.id)
      this.q.deleteOriginal.run(dataset.id)
    }
  }

  clearBars({ symbol, from, to }) {
    if (symbol && from && to) this.q.deleteBarsRange.run(symbol, from, to)
    else if (symbol) this.q.deleteBarsSymbol.run(symbol)
    else this.q.deleteBarsAll.run()
    this.refreshDatasetStats()
  }

  /* ---------------------------------------------------------- predictions */

  predictions(limit = 200) {
    return this.q.listPredictions.all(Math.max(1, Math.min(500, Number(limit) || 200))).map(mapPredictionRow)
  }

  prediction(id) {
    const row = this.q.getPrediction.get(id)
    if (row === undefined) return undefined
    const prediction = mapPredictionRow(row)
    const comparison = this.comparison(id)
    if (comparison !== undefined) prediction.comparison = comparison
    return prediction
  }

  allPredictions() {
    return this.q.allPredictions.all().map(mapPredictionRow)
  }

  insertPrediction(prediction) {
    this.q.insertPrediction.run(
      prediction.id, prediction.symbol, prediction.mode, prediction.horizon,
      prediction.reason ?? null, prediction.status, prediction.datasetId,
      prediction.contextStart ?? null, prediction.contextEnd ?? null,
      prediction.targetStart ?? null, prediction.targetEnd ?? null,
      prediction.createdAt, prediction.dueAt ?? null,
      prediction.revealedAt ?? null, prediction.completedAt ?? null,
      JSON.stringify(prediction.predicted ?? []),
      prediction.actual === undefined || prediction.actual === null ? null : JSON.stringify(prediction.actual),
      JSON.stringify(prediction.meta ?? {}),
    )
  }

  updatePrediction(prediction) {
    this.q.updatePrediction.run(
      prediction.symbol, prediction.reason ?? null, prediction.status, prediction.horizon,
      prediction.targetStart ?? null, prediction.targetEnd ?? null,
      prediction.dueAt ?? null,
      prediction.revealedAt ?? null, prediction.completedAt ?? null,
      JSON.stringify(prediction.predicted ?? []),
      prediction.actual === undefined || prediction.actual === null ? null : JSON.stringify(prediction.actual),
      JSON.stringify(prediction.meta ?? {}), prediction.id,
    )
  }

  deletePrediction(id) {
    this.q.deleteComparison.run(id)
    this.q.deletePrediction.run(id)
  }

  refreshDue(today) {
    this.q.refreshDue.run(today)
  }

  duePredictions(limit = 20) {
    return this.q.duePredictions.all(Math.max(1, Math.min(50, Number(limit) || 20))).map((row) => ({
      id: row.id,
      symbol: row.symbol,
      createdAt: Number(row.created_at),
      targetEnd: row.target_end,
    }))
  }

  /* --------------------------------------------------------- comparisons */

  comparison(id) {
    const row = this.q.getComparison.get(id)
    if (row === undefined) return undefined
    return {
      predictionId: row.prediction_id,
      createdAt: row.created_at,
      direction: parseJson(row.direction_json, {}),
      magnitude: parseJson(row.magnitude_json, {}),
      tags: parseJson(row.tags_json, []),
      summary: parseJson(row.summary_json, {}),
    }
  }

  saveComparison(comparison) {
    this.q.saveComparison.run(
      comparison.predictionId, comparison.createdAt,
      JSON.stringify(comparison.direction ?? {}),
      JSON.stringify(comparison.magnitude ?? {}),
      JSON.stringify(comparison.tags ?? []),
      JSON.stringify(comparison.summary ?? {}),
    )
  }

  allComparisons() {
    return this.q.listComparisons.all().map((row) => ({
      predictionId: row.prediction_id,
      createdAt: row.created_at,
      symbol: row.symbol,
      mode: row.mode,
      horizon: Number(row.horizon),
      completedAt: row.completed_at,
      direction: parseJson(row.direction_json, {}),
      magnitude: parseJson(row.magnitude_json, {}),
      tags: parseJson(row.tags_json, []),
      summary: parseJson(row.summary_json, {}),
    }))
  }

  /* ------------------------------------------------------------ settings */

  settings() {
    const values = { ...DEFAULT_SETTINGS }
    for (const row of this.q.settings.all()) {
      values[row.key] = parseJson(row.value, row.value)
    }
    return values
  }

  clientSettings() {
    const values = this.settings()
    return {
      networkAssist: predicate(values.networkAssist),
      ocrEndpoint: typeof values.ocrEndpoint === 'string' ? values.ocrEndpoint : '',
      ocrModel: typeof values.ocrModel === 'string' ? values.ocrModel : '',
      ocrConfigured: typeof values.ocrEndpoint === 'string' && values.ocrEndpoint.trim() !== '',
      keepOriginals: predicate(values.keepOriginals),
    }
  }

  saveSettings(patch) {
    const allowed = ['networkAssist', 'ocrEndpoint', 'ocrModel', 'ocrKey', 'keepOriginals']
    for (const key of allowed) {
      if (patch === null || typeof patch !== 'object' || !(key in patch)) continue
      let value = patch[key]
      if (key === 'networkAssist' || key === 'keepOriginals') value = value === true
      else value = typeof value === 'string' ? value.trim() : ''
      this.q.putSetting.run(key, JSON.stringify(value))
    }
  }

  /* -------------------------------------------------------------- counts */

  stats() {
    const byStatus = {}
    for (const row of this.q.counts.all()) byStatus[row.status] = Number(row.n)
    return {
      predictions: Object.values(byStatus).reduce((sum, n) => sum + n, 0),
      byStatus,
      bars: Number(this.q.barCount.get().n),
      datasets: Number(this.q.datasetCount.get().n),
    }
  }

  saveOriginal(datasetId, { filename, mime, data }) {
    const row = this.q.getDataset.get(datasetId)
    if (row === undefined) return
    this.q.putOriginal.run(datasetId, filename ?? null, mime ?? null, data, Date.now())
    this.q.updateDataset.run(
      row.name, row.start_date, row.end_date, row.bar_count,
      1, filename ?? null, row.note, datasetId,
    )
  }

  original(datasetId) {
    return this.q.getOriginal.get(datasetId)
  }

  deleteOriginal(datasetId) {
    this.q.deleteOriginal.run(datasetId)
  }

  reset() {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      this.db.exec(`DROP TABLE IF EXISTS originals; DROP TABLE IF EXISTS comparisons;
        DROP TABLE IF EXISTS predictions; DROP TABLE IF EXISTS bars;
        DROP TABLE IF EXISTS datasets; DROP TABLE IF EXISTS settings;`)
      this.db.exec(SCHEMA)
      this.db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`)
      this.db.exec('COMMIT')
      return true
    } catch (error) {
      try { this.db.exec('ROLLBACK') } catch { /* ignore */ }
      throw error
    }
  }
}

function mapBar(row) {
  return {
    date: row.date,
    open: Number(row.open),
    high: Number(row.high),
    low: Number(row.low),
    close: Number(row.close),
    volume: row.volume === null || row.volume === undefined ? null : Number(row.volume),
    symbol: row.symbol,
    datasetId: row.dataset_id,
  }
}

function mapDataset(row) {
  return {
    id: row.id,
    symbol: row.symbol,
    name: row.name,
    source: row.source,
    createdAt: Number(row.created_at),
    startDate: row.start_date,
    endDate: row.end_date,
    barCount: Number(row.bar_count),
    keepOriginal: predicate(row.keep_original),
    originalName: row.original_name,
    note: row.note,
  }
}

function mapPredictionRow(row) {
  return {
    id: row.id,
    symbol: row.symbol,
    mode: row.mode,
    horizon: Number(row.horizon),
    reason: row.reason,
    status: row.status,
    datasetId: row.dataset_id,
    datasetName: row.dataset_name ?? null,
    datasetSource: row.dataset_source ?? null,
    contextStart: row.context_start,
    contextEnd: row.context_end,
    targetStart: row.target_start,
    targetEnd: row.target_end,
    createdAt: Number(row.created_at),
    dueAt: row.due_at,
    revealedAt: row.revealed_at === null ? null : Number(row.revealed_at),
    completedAt: row.completed_at === null ? null : Number(row.completed_at),
    predicted: parseJson(row.predicted_json, []),
    actual: parseJson(row.actual_json, null),
    meta: parseJson(row.meta_json, {}),
    comparison: row.tags_json === undefined || row.tags_json === null
      ? undefined
      : {
          predictionId: row.id,
          createdAt: Number(row.created_at),
          direction: parseJson(row.direction_json, {}),
          magnitude: parseJson(row.magnitude_json, {}),
          tags: parseJson(row.tags_json, []),
          summary: parseJson(row.summary_json, {}),
        },
  }
}

export { DEFAULT_SETTINGS }
