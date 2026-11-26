#!/usr/bin/env node
/**
 * 预判 · 演示数据 — 只给本地开发和截图用。
 *
 *   node seed.js                  写入 <插件目录>/data（仅源码目录）
 *   node seed.js --force          覆盖已存在的演示库
 *   node seed.js --dir D:\tmp\x   写入指定目录（不会碰 ~/.yupan）
 *   DSH_YUPAN_DATA=... node seed.js
 *
 * 默认只写仓库内 data/，绝不写用户目录 ~/.yupan：真实记录在那里，
 * 演示数据不应该覆盖它。数据格式与插件运行时完全一致（SQLite，
 * 表结构与 lib/db.js 相同），所以种子写完、重启 DSH 就能直接看到。
 */
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { openStore } from './lib/db.js'
import { compareBars } from './lib/compare.js'

const HERE = dirname(fileURLToPath(import.meta.url))
const USER_ROOT = join(homedir(), '.yupan')
const insideNodeModules = (path) => path.split(/[\\/]+/).includes('node_modules')

const argv = process.argv.slice(2)
const force = argv.includes('--force')
const dirIndex = argv.indexOf('--dir')
let explicit = ''
if (dirIndex >= 0) {
  const value = argv[dirIndex + 1]
  if (value === undefined || value.startsWith('--')) {
    console.error('--dir 后面要跟一个目录')
    process.exit(1)
  }
  explicit = value
}

const env = typeof process.env.DSH_YUPAN_DATA === 'string' ? process.env.DSH_YUPAN_DATA.trim() : ''
const target = explicit !== ''
  ? resolve(explicit)
  : env !== ''
    ? resolve(env)
    : insideNodeModules(HERE)
      ? ''
      : join(HERE, 'data')

if (target === '') {
  console.error('这个脚本只用于插件源码目录；安装后的包请用 --dir 指定一个临时目录。')
  process.exit(1)
}
if (target === resolve(USER_ROOT)) {
  console.error('拒绝写入 ~/.yupan：那是真实记录目录。请用 --dir 指定临时目录。')
  process.exit(1)
}

const dbFile = join(target, 'yupan.db')
if (!force && ['', '-wal', '-shm'].some((suffix) => existsSync(dbFile + suffix))) {
  console.error(`演示库已存在：${dbFile}\n加 --force 覆盖。`)
  process.exit(1)
}

mkdirSync(target, { recursive: true })
for (const suffix of ['', '-wal', '-shm']) {
  if (existsSync(dbFile + suffix)) rmSync(dbFile + suffix, { force: true })
}

/* ------------------------------------------------------------- data */

const now = Date.now()
const DAY = 24 * 60 * 60 * 1000
const iso = (date) => date.toISOString().slice(0, 10)

const isWeekday = (date) => {
  const day = date.getUTCDay()
  return day !== 0 && day !== 6
}

const today = new Date(`${iso(new Date())}T00:00:00Z`)
const endDate = (() => {
  const cursor = new Date(today)
  while (!isWeekday(cursor)) cursor.setUTCDate(cursor.getUTCDate() - 1)
  return cursor
})()

const weekdaysBack = (end, count) => {
  const dates = []
  const cursor = new Date(end)
  while (dates.length < count) {
    if (isWeekday(cursor)) dates.push(new Date(cursor))
    cursor.setUTCDate(cursor.getUTCDate() - 1)
  }
  return dates.reverse()
}

const weekdaysForward = (start, count) => {
  const dates = []
  const cursor = new Date(start)
  cursor.setUTCDate(cursor.getUTCDate() + 1)
  while (dates.length < count) {
    if (isWeekday(cursor)) dates.push(new Date(cursor))
    cursor.setUTCDate(cursor.getUTCDate() + 1)
  }
  return dates
}

/** Fixed-seed PRNG so the demo looks the same on every machine. */
const rng = (() => {
  let state = 0x5eed2026
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
})()

const round = (value) => Math.round(value * 100) / 100

function makeBars(dates) {
  let close = 118.4
  return dates.map((date) => {
    const drift = (rng() - 0.48) * 0.028
    const open = round(close * (1 + (rng() - 0.5) * 0.012))
    const next = round(open * (1 + drift))
    const high = round(Math.max(open, next) * (1 + rng() * 0.012))
    const low = round(Math.min(open, next) * (1 - rng() * 0.012))
    close = next
    return {
      date: iso(date),
      open,
      high,
      low,
      close,
      volume: Math.round(800000 + rng() * 1200000),
    }
  })
}

const allDates = weekdaysBack(endDate, 120)
const bars = makeBars(allDates)
const datasetId = 'seed-demo-bars'
const symbol = 'DEMO'
const first = bars[0]
const last = bars[bars.length - 1]

const withBias = (bar, bias) => ({
  date: bar.date,
  open: round(bar.open * (1 + bias.open)),
  high: round(bar.high * (1 + bias.high)),
  low: round(bar.low * (1 + bias.low)),
  close: round(bar.close * (1 + bias.close)),
})

const store = openStore(dbFile)
try {
  store.createDataset({
    id: datasetId,
    symbol,
    name: '演示数据 · DEMO',
    source: 'seed',
    createdAt: now,
    startDate: first.date,
    endDate: last.date,
    barCount: bars.length,
    keepOriginal: false,
    note: 'seed.js 生成的虚构行情，只用于演示和截图。',
  })
  store.insertBars(bars.map((bar) => ({ ...bar, symbol, datasetId })), 'overwrite')
  store.refreshDatasetStats([datasetId])

  let cursor = 25
  const take = () => {
    const slice = bars.slice(cursor, cursor + 5)
    cursor += 5
    return slice
  }

  /* Two completed replay challenges with different biases. */
  const doneWindows = [
    { bias: { open: 0.004, high: 0.012, low: -0.004, close: 0.011 }, reason: '假突破后回落，低点比实际更低。' },
    { bias: { open: -0.002, high: -0.011, low: 0.009, close: -0.008 }, reason: '缩量回踩，判断收盘会收在昨收下方。' },
  ]
  for (const item of doneWindows) {
    const actual = take()
    const predicted = actual.map((bar) => withBias(bar, item.bias))
    const prevClose = bars[cursor - 6]?.close
    const comparison = compareBars(predicted, actual, prevClose)
    const id = `seed-done-${cursor}`
    store.insertPrediction({
      id,
      symbol,
      mode: 'blind',
      horizon: 5,
      reason: item.reason,
      status: 'done',
      datasetId,
      contextStart: bars[cursor - 12]?.date ?? null,
      contextEnd: bars[cursor - 6]?.date ?? null,
      targetStart: actual[0].date,
      targetEnd: actual[actual.length - 1].date,
      createdAt: now - (doneWindows.length * 2 - doneWindows.indexOf(item)) * DAY * 3,
      dueAt: actual[actual.length - 1].date,
      revealedAt: now - DAY,
      completedAt: now - DAY,
      predicted,
      actual,
      meta: { prevClose: prevClose ?? null, datasetName: '演示数据 · DEMO' },
    })
    store.saveComparison({ predictionId: id, createdAt: now - DAY, ...comparison })
  }

  /* A due future call: the window closed, actuals are still missing. */
  const dueActual = bars.slice(-5)
  const duePredicted = dueActual.map((bar, index) => ({
    date: bar.date,
    open: round(dueActual[0].close * (1 + index * 0.002)),
    high: round(dueActual[0].close * (1.012 + index * 0.002)),
    low: round(dueActual[0].close * (0.997 + index * 0.002)),
    close: round(dueActual[0].close * (1 + index * 0.003)),
  }))
  store.insertPrediction({
    id: 'seed-due-future',
    symbol,
    mode: 'future',
    horizon: 5,
    reason: '已到期的未来预测，等着填实际值。',
    status: 'due',
    datasetId: '',
    contextStart: bars[bars.length - 12].date,
    contextEnd: bars[bars.length - 6].date,
    targetStart: dueActual[0].date,
    targetEnd: dueActual[dueActual.length - 1].date,
    createdAt: now - DAY * 10,
    dueAt: dueActual[dueActual.length - 1].date,
    revealedAt: null,
    completedAt: null,
    predicted: duePredicted,
    actual: null,
    meta: { prevClose: bars[bars.length - 6].close, datasetName: null },
  })

  /* An awaiting future call. */
  const futureDates = weekdaysForward(endDate, 5)
  const closeNow = last.close
  store.insertPrediction({
    id: 'seed-awaiting-future',
    symbol,
    mode: 'future',
    horizon: 5,
    reason: '下周的走势判断：先回踩再走高。',
    status: 'awaiting',
    datasetId: '',
    contextStart: bars[bars.length - 12].date,
    contextEnd: last.date,
    targetStart: iso(futureDates[0]),
    targetEnd: iso(futureDates[futureDates.length - 1]),
    createdAt: now - DAY * 2,
    dueAt: iso(futureDates[futureDates.length - 1]),
    revealedAt: null,
    completedAt: null,
    predicted: futureDates.map((date, index) => ({
      date: iso(date),
      open: round(closeNow * (0.995 + index * 0.002)),
      high: round(closeNow * (1.006 + index * 0.002)),
      low: round(closeNow * (0.991 + index * 0.002)),
      close: round(closeNow * (1.002 + index * 0.003)),
    })),
    actual: null,
    meta: { prevClose: closeNow, datasetName: null },
  })

  /* One draft, still being drawn. */
  const laterDates = weekdaysForward(futureDates[futureDates.length - 1], 5)
  store.insertPrediction({
    id: 'seed-draft',
    symbol: '',
    mode: 'future',
    horizon: 5,
    reason: '',
    status: 'drawing',
    datasetId: '',
    contextStart: null,
    contextEnd: null,
    targetStart: iso(laterDates[0]),
    targetEnd: iso(laterDates[laterDates.length - 1]),
    createdAt: now - 1000 * 60 * 30,
    dueAt: iso(laterDates[laterDates.length - 1]),
    revealedAt: null,
    completedAt: null,
    predicted: [],
    actual: null,
    meta: { prevClose: null, datasetName: null },
  })

  console.log(`演示库已写入：${dbFile}`)
  console.log(`  ${bars.length} 根日线 · 5 条预测（2 条已完成、1 条待填、1 条待揭晓、1 条待画）`)
  console.log('重启或刷新 DSH 即可看到。别把演示数据提交到仓库；拍完截图可整体删除该目录。')
} finally {
  store.close()
}
