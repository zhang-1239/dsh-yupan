/**
 * Host half of the 预判 (forecast journal) bundle.
 *
 * The browser never receives a market feed: every bar here came from a file the
 * user imported or a value the user confirmed. This half owns the local SQLite
 * database, serves indexed slices, and stores predictions/comparisons in their
 * own tables. Optional screenshot OCR and column-name assistance only return
 * candidates; the browser asks the user to confirm before calling a write route.
 *
 * Every request passes the DSH access check before any route logic:
 * `ctx.connection.requestRejection(req)` runs the Host/Origin fence (403) and
 * the browser-session / API-Peer check (401). The same-origin check stays in
 * front as a cheap first fence, but it is not the only one.
 */
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { openStore } from './lib/db.js'
import { aggregateProfile, compareBars } from './lib/compare.js'
import { cellNumber, guessMapping, normalizeDate, parseTabular } from './lib/parse.js'
import { endpointOf, recognizeImage, suggestMapping } from './lib/ocr.js'

const ROUTE = '/yupan'
const MAX_BODY_BYTES = 72 * 1024 * 1024
const MAX_IMAGE_BYTES = 24 * 1024 * 1024
const MAX_HORIZON = 60
const CONTEXT_BARS = 60
const IMPORT_TTL_MS = 20 * 60 * 1000
const MAX_IMPORTS = 4

const PRICE_FIELDS = ['open', 'high', 'low', 'close']

const HERE = dirname(fileURLToPath(import.meta.url))
const DEFAULT_ROOT = join(homedir(), '.yupan')
const insideNodeModules = (path) => path.split(/[\\/]+/).includes('node_modules')

/**
 * 数据目录优先级（取到第一个就用它，绝不写 node_modules）：
 *   1. 插件配置 `config.dataRoot`（`cordis.patch.yml` 的 `config.dataRoot`）
 *   2. 环境变量 `DSH_YUPAN_DATA`
 *   3. 仓库内 `data/`（仅开发：插件目录不在 node_modules，且该目录已由 seed.js 建好）
 *   4. 仓库父级的 `data/`（仅开发，兼容旧版本默认的 `D:\yupan\data`）
 *   5. 用户目录 `~/.yupan`（Windows 为 `C:\Users\<用户名>\.yupan`）
 */
function resolveDataRoot(config) {
  const explicit = typeof config?.dataRoot === 'string' ? config.dataRoot.trim() : ''
  if (explicit !== '') return resolve(explicit)
  const fromEnv = typeof process.env.DSH_YUPAN_DATA === 'string' ? process.env.DSH_YUPAN_DATA.trim() : ''
  if (fromEnv !== '') return resolve(fromEnv)
  if (!insideNodeModules(HERE)) {
    const repoData = join(HERE, 'data')
    if (existsSync(repoData)) return repoData
    const legacyData = join(dirname(HERE), 'data')
    if (existsSync(legacyData)) return legacyData
  }
  return DEFAULT_ROOT
}

export const inject = ['webServer', 'connection']

export function apply(ctx, config) {
  const dataRoot = resolveDataRoot(config)
  const databaseFile = join(dataRoot, 'yupan.db')
  let store
  let opening = false

  const getStore = () => {
    if (store === undefined) {
      if (opening) throw new Error('数据库正在打开')
      opening = true
      try {
        store = openStore(databaseFile)
      } finally {
        opening = false
      }
    }
    return store
  }

  ctx.effect(() => () => {
    store?.close()
    store = undefined
  })

  const imports = new Map()

  const cleanupImports = () => {
    const now = Date.now()
    for (const [id, entry] of imports) {
      if (now - entry.createdAt > IMPORT_TTL_MS) imports.delete(id)
    }
    if (imports.size >= MAX_IMPORTS) {
      const oldest = [...imports.entries()].sort((left, right) => left[1].createdAt - right[1].createdAt)[0]
      if (oldest !== undefined) imports.delete(oldest[0])
    }
  }

  const handler = async (req, res) => {
    try {
      if (!sameOrigin(req)) {
        sendJson(res, 403, { error: 'forbidden', detail: 'cross-origin request refused' })
        return
      }
      /* 每个请求先过 DSH 访问检查：没有有效 DSH 凭据返回 401，不可信来源
         返回 403，都在任何路由逻辑之前。拿不到 connection 服务时失败关闭。 */
      const connection = ctx.connection
      if (connection === undefined || typeof connection.requestRejection !== 'function') {
        sendJson(res, 503, { error: 'access-check-unavailable', detail: '缺少 DSH 访问检查，已拒绝请求' })
        return
      }
      const rejection = connection.requestRejection(req)
      if (rejection !== undefined) {
        sendJson(res, rejection, {
          error: rejection === 401 ? 'unauthorized' : 'forbidden',
          detail: rejection === 401 ? 'DSH 会话无效或缺失，请从 dsh 打印的地址重新打开页面' : 'DSH 拒绝了这次请求的来源',
        })
        return
      }
      const url = new URL(req.url ?? '/', 'http://yupan.local')
      const pathname = url.pathname
      if (pathname !== ROUTE && !pathname.startsWith(`${ROUTE}/`)) {
        sendJson(res, 404, { error: 'not-found' })
        return
      }
      const route = pathname.slice(ROUTE.length) || '/'
      const method = (req.method ?? 'GET').toUpperCase()
      const db = getStore()

      if (route === '/state' && method === 'GET') {
        db.refreshDue(todayString())
        sendJson(res, 200, { ...stateOf(db), dataFile: databaseFile })
        return
      }
      if (route === '/bars' && method === 'GET') {
        const symbol = requiredSymbol(url.searchParams.get('symbol'))
        const from = optionalDate(url.searchParams.get('from')) ?? '0000-01-01'
        const to = optionalDate(url.searchParams.get('to')) ?? '9999-12-31'
        const limit = clampInt(url.searchParams.get('limit'), 200, 1, 1000)
        const order = url.searchParams.get('order') === 'desc' ? 'desc' : 'asc'
        sendJson(res, 200, { symbol, bars: db.bars(symbol, { from, to, limit, order }) })
        return
      }
      if (route === '/datasets' && method === 'GET') {
        sendJson(res, 200, { datasets: db.datasets() })
        return
      }
      if (route === '/setup' && method === 'POST') {
        sendJson(res, 200, setupPrediction(db, await readJson(req)))
        return
      }
      if (route === '/predictions' && method === 'POST') {
        const body = await readJson(req)
        const result = createPrediction(db, body)
        sendJson(res, 201, result)
        return
      }
      if (route === '/profile' && method === 'GET') {
        db.refreshDue(todayString())
        sendJson(res, 200, aggregateProfile(db.allComparisons()))
        return
      }
      if (route === '/settings' && method === 'GET') {
        sendJson(res, 200, db.clientSettings())
        return
      }
      if (route === '/settings' && method === 'POST') {
        const body = await readJson(req)
        applySettings(db, body)
        sendJson(res, 200, db.clientSettings())
        return
      }
      if (route === '/import/parse' && method === 'POST') {
        cleanupImports()
        const body = await readJson(req)
        const parsed = parseImport(body)
        const id = randomUUID()
        imports.set(id, { ...parsed, createdAt: Date.now() })
        const guess = guessMapping(parsed.table)
        sendJson(res, 200, {
          importId: id,
          kind: parsed.table.kind,
          sheetName: parsed.table.sheetName,
          columns: parsed.table.columns,
          rows: parsed.table.rows.slice(parsed.table.headerRow >= 0 ? 1 : 0, (parsed.table.headerRow >= 0 ? 1 : 0) + 12),
          normalizedPreview: normalizedPreview(parsed.table, guess.mapping),
          totalRows: parsed.table.totalRows,
          headerRow: parsed.table.headerRow,
          warnings: parsed.table.warnings,
          suggestedSymbol: parsed.table.suggestedSymbol,
          guess,
          filename: parsed.filename,
        })
        return
      }
      if (route === '/import/ai-map' && method === 'POST') {
        cleanupImports()
        const body = await readJson(req)
        const entry = imports.get(String(body.importId ?? ''))
        if (entry === undefined) {
          sendJson(res, 404, { error: 'import-expired', detail: '解析结果已过期，请重新上传文件' })
          return
        }
        const headers = entry.table.columns.map((column) => column.label)
        const samples = entry.table.rows.slice(entry.table.headerRow >= 0 ? 1 : 0, (entry.table.headerRow >= 0 ? 1 : 0) + 3)
        const settings = db.settings()
        sendJson(res, 200, await suggestMapping(headers, samples, settings))
        return
      }
      if (route === '/import/confirm' && method === 'POST') {
        cleanupImports()
        const body = await readJson(req)
        const result = confirmImport(db, imports, body)
        sendJson(res, 201, result)
        return
      }
      if (route === '/ocr' && method === 'POST') {
        const body = await readJson(req)
        const image = String(body.image ?? '')
        if (!/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(image)) {
          sendJson(res, 400, { error: 'invalid-image', detail: '请上传 PNG/JPEG/WebP 截图' })
          return
        }
        if (Buffer.byteLength(image, 'utf8') > MAX_IMAGE_BYTES) {
          sendJson(res, 413, { error: 'image-too-large', detail: '图片超过 24MB' })
          return
        }
        const settings = db.settings()
        sendJson(res, 200, await recognizeImage(image, settings))
        return
      }
      if (route === '/export' && method === 'GET') {
        const payload = exportAll(db)
        sendDownload(res, payload)
        return
      }
      if (route === '/data/clear' && method === 'POST') {
        const body = await readJson(req)
        clearData(db, body)
        sendJson(res, 200, { ...stateOf(db) })
        return
      }
      if (route === '/reset' && method === 'POST') {
        const body = await readJson(req)
        if (body.confirm !== 'DELETE') {
          sendJson(res, 400, { error: 'confirmation-required', detail: '请输入 DELETE 确认清空' })
          return
        }
        store.close()
        store = undefined
        const fresh = openStore(databaseFile)
        fresh.reset()
        fresh.close()
        store = openStore(databaseFile)
        sendJson(res, 200, { ...stateOf(store) })
        return
      }

      const datasetMatch = /^\/datasets\/([A-Za-z0-9-]+)$/.exec(route)
      if (datasetMatch !== null) {
        const datasetId = datasetMatch[1]
        if (method === 'GET') {
          const dataset = db.dataset(datasetId)
          if (dataset === undefined) {
            sendJson(res, 404, { error: 'not-found' })
            return
          }
          const bars = db.datasetBars(datasetId, 40, 0)
          sendJson(res, 200, { dataset, bars, hasOriginal: db.original(datasetId) !== undefined })
          return
        }
        if (method === 'DELETE') {
          db.deleteDataset(datasetId)
          sendJson(res, 200, { deleted: datasetId })
          return
        }
      }

      const originalMatch = /^\/originals\/([A-Za-z0-9-]+)$/.exec(route)
      if (originalMatch !== null && method === 'GET') {
        const original = db.original(originalMatch[1])
        if (original === undefined) {
          sendJson(res, 404, { error: 'not-found' })
          return
        }
        const buffer = Buffer.from(original.data)
        res.writeHead(200, {
          'content-type': original.mime || 'application/octet-stream',
          'content-length': buffer.length,
          'content-disposition': `attachment; filename="${encodeURIComponent(original.filename || 'original')}"`,
          'cache-control': 'no-store',
        })
        res.end(buffer)
        return
      }
      if (originalMatch !== null && method === 'DELETE') {
        db.deleteOriginal(originalMatch[1])
        sendJson(res, 200, { deleted: originalMatch[1] })
        return
      }

      const predictionMatch = /^\/predictions\/([A-Za-z0-9-]+)$/.exec(route)
      if (predictionMatch !== null) {
        const id = predictionMatch[1]
        if (method === 'GET') {
          const detail = predictionDetail(db, id)
          sendJson(res, 200, detail)
          return
        }
        if (method === 'PATCH') {
          const body = await readJson(req)
          const detail = updatePrediction(db, id, body)
          sendJson(res, 200, detail)
          return
        }
        if (method === 'DELETE') {
          db.deletePrediction(id)
          sendJson(res, 200, { deleted: id })
          return
        }
      }

      const actualMatch = /^\/predictions\/([A-Za-z0-9-]+)\/actual$/.exec(route)
      if (actualMatch !== null && method === 'POST') {
        const body = await readJson(req)
        const detail = fillActual(db, actualMatch[1], body)
        sendJson(res, 200, detail)
        return
      }

      sendJson(res, 404, { error: 'not-found' })
    } catch (error) {
      const status = Number.isInteger(error?.status) ? error.status : 500
      const code = typeof error?.code === 'string' ? error.code : 'internal-error'
      const detail = error instanceof Error ? error.message : String(error)
      if (status >= 500) ctx.logger?.warn?.(`yupan: ${detail}`)
      sendJson(res, status, { error: code, detail, ...(error?.details ? { details: error.details } : {}) })
    }
  }

  ctx.effect(() => ctx.webServer.register({ kind: 'prefix', path: ROUTE, handler }))
}

/* --------------------------------------------------------------- state */

function stateOf(db) {
  const predictions = db.predictions(500).map((prediction) => {
    const { predicted, actual, meta, comparison, ...rest } = prediction
    return {
      ...rest,
      preview: predicted[0] ?? null,
      lastPredicted: predicted[predicted.length - 1] ?? null,
      closes: predicted.map((bar) => bar.close),
      actualCloses: Array.isArray(actual) ? actual.map((bar) => bar.close) : null,
      tags: comparison?.tags ?? [],
      summary: comparison?.summary ?? null,
    }
  })
  const stats = db.stats()
  return {
    predictions,
    dueList: db.duePredictions(20),
    datasets: db.datasets(),
    symbols: db.symbols(),
    settings: db.clientSettings(),
    stats: {
      ...stats,
      due: Number(stats.byStatus?.due ?? 0),
      drawing: Number(stats.byStatus?.drawing ?? 0),
    },
    today: todayString(),
  }
}

/* ------------------------------------------------------------- setup */

function setupPrediction(db, body) {
  const mode = body.mode === 'blind' ? 'blind' : body.mode === 'future' ? 'future' : null
  if (mode === null) throw httpError(400, 'invalid-mode', '模式必须是 blind 或 future')
  const dataset = db.dataset(String(body.datasetId ?? ''))
  if (dataset === undefined) throw httpError(404, 'dataset-not-found', '所选数据集不存在')
  const symbol = requiredSymbol(body.symbol || dataset.symbol)
  const horizon = clampInt(body.horizon, 5, 1, MAX_HORIZON)
  const requestedStart = optionalDate(body.startDate)
  const allFrom = dataset.startDate
  const allTo = dataset.endDate

  let context = []
  let target = []
  let cutoff = null

  if (mode === 'blind') {
    if (requestedStart !== null) {
      target = db.bars(symbol, { from: requestedStart, to: allTo, limit: horizon, order: 'asc' })
      const before = dayBefore(target[0]?.date ?? requestedStart)
      context = db.bars(symbol, { from: allFrom, to: before, limit: CONTEXT_BARS, order: 'desc' })
    } else {
      const tail = db.bars(symbol, { from: allFrom, to: allTo, limit: horizon, order: 'desc' })
      target = [...tail].reverse()
      const before = dayBefore(target[0]?.date ?? allTo)
      context = db.bars(symbol, { from: allFrom, to: before, limit: CONTEXT_BARS, order: 'desc' })
    }
    context = [...context].reverse()
    cutoff = context[context.length - 1]?.date ?? null
    if (target.length < horizon) {
      throw Object.assign(
        httpError(409, 'not-enough-bars', `所选区间之后只有 ${target.length} 根数据，无法遮住 ${horizon} 根`),
        { details: { available: target.length, horizon } },
      )
    }
  } else {
    const tail = db.bars(symbol, { from: allFrom, to: allTo, limit: CONTEXT_BARS, order: 'desc' })
    context = [...tail].reverse()
    cutoff = context[context.length - 1]?.date ?? null
    const anchor = laterDate(requestedStart ?? todayString(), cutoff ?? todayString())
    target = nextWeekdays(anchor, horizon).map((date) => ({ date }))
  }

  const targetDates = target.map((bar) => bar.date)
  const base = lastClose(context)
  const defaultBars = targetDates.map((date) => ({
    date,
    open: base,
    high: base,
    low: base,
    close: base,
  }))

  return {
    mode,
    symbol,
    dataset,
    context,
    targetDates,
    defaultBars,
    cutoff,
    contextStart: context[0]?.date ?? null,
    contextEnd: cutoff,
    today: todayString(),
    horizon,
  }
}

/* --------------------------------------------------------- predictions */

function createPrediction(db, body) {
  const mode = body.mode === 'blind' ? 'blind' : body.mode === 'future' ? 'future' : null
  if (mode === null) throw httpError(400, 'invalid-mode', '模式必须是 blind 或 future')
  const horizon = clampInt(body.horizon, 5, 1, MAX_HORIZON)
  const draft = body.draft === true || body.complete === false
  const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 2000) : ''
  const now = Date.now()
  const dataset = body.datasetId ? db.dataset(String(body.datasetId)) : null
  let symbol = ''
  let targetDates = []
  let contextStart = null
  let contextEnd = null
  let prevClose
  let predicted

  if (mode === 'blind') {
    if (dataset === undefined || dataset === null) throw httpError(404, 'dataset-not-found', '回放挑战需要选择一个数据集')
    symbol = requiredSymbol(body.symbol || dataset.symbol)
    targetDates = normalizeDateList(body.targetDates)
    if (targetDates.length !== horizon) throw httpError(400, 'invalid-target-dates', '目标日期数量与预测周期不一致')
    contextStart = optionalDate(body.contextStart)
    contextEnd = optionalDate(body.contextEnd)
    if (contextEnd !== null && targetDates[0] <= contextEnd) {
      throw httpError(400, 'invalid-target-dates', '目标日期必须晚于历史数据的截止日期')
    }
    predicted = normalizePredictionBars(body.predicted, targetDates)
    prevClose = contextEnd === null ? undefined : db.barAt(symbol, contextEnd)?.close
  } else {
    symbol = optionalLabel(body.symbol)
    targetDates = resolveFutureTargetDates(body.targetDates, body.startDate, horizon)
    contextStart = optionalDate(body.contextStart)
    contextEnd = optionalDate(body.contextEnd)
    predicted = normalizePredictionBars(body.predicted, targetDates, true)
    prevClose = contextEnd === null || symbol === '' ? undefined : db.barAt(symbol, contextEnd)?.close
  }

  const bounds = dateBounds(targetDates)
  const prediction = {
    id: randomUUID(),
    symbol,
    mode,
    horizon,
    reason,
    status: 'drawing',
    datasetId: dataset?.id ?? '',
    contextStart,
    contextEnd,
    targetStart: bounds.start,
    targetEnd: bounds.end,
    createdAt: now,
    dueAt: bounds.end,
    revealedAt: null,
    completedAt: null,
    predicted,
    actual: null,
    meta: { prevClose: prevClose ?? null, datasetName: dataset?.name ?? null },
  }

  if (!draft) {
    if (mode === 'blind') {
      const actual = actualForBars(db, symbol, targetDates)
      const comparison = compareBars(predicted, actual, prevClose)
      prediction.status = 'done'
      prediction.actual = actual
      prediction.revealedAt = now
      prediction.completedAt = now
      db.insertPrediction(prediction)
      db.saveComparison({ predictionId: prediction.id, createdAt: now, ...comparison })
    } else {
      prediction.status = bounds.end !== null && bounds.end <= todayString() ? 'due' : 'awaiting'
      db.insertPrediction(prediction)
    }
  } else {
    db.insertPrediction(prediction)
  }

  return predictionDetail(db, prediction.id)
}

function updatePrediction(db, id, body) {
  const prediction = db.prediction(id)
  if (prediction === undefined) throw httpError(404, 'not-found', '预测记录不存在')
  const now = Date.now()

  if (typeof body.reason === 'string') prediction.reason = body.reason.trim().slice(0, 2000)
  if (prediction.mode === 'future' && body.symbol !== undefined) {
    prediction.symbol = optionalLabel(body.symbol)
  }

  const wantsComplete = body.complete === true
  if (prediction.status === 'done') {
    if (body.predicted !== undefined || body.targetDates !== undefined || body.horizon !== undefined || wantsComplete) {
      throw httpError(409, 'already-done', '已完成的记录不能再改预测值')
    }
    db.updatePrediction(prediction)
    return predictionDetail(db, id)
  }

  if (prediction.mode === 'blind') {
    if (body.targetDates !== undefined || body.horizon !== undefined) {
      throw httpError(400, 'blind-window-fixed', '回放挑战的目标区间不能修改')
    }
    if (body.predicted !== undefined) {
      const targetDates = prediction.predicted.map((bar) => bar.date)
      prediction.predicted = normalizePredictionBars(body.predicted, targetDates)
      if (prediction.status !== 'drawing') prediction.status = 'awaiting'
    }
    if (wantsComplete) {
      if (prediction.predicted.length !== prediction.horizon) {
        throw httpError(400, 'incomplete-prediction', '预测值还没画完')
      }
      const actual = actualForBars(db, prediction.symbol, prediction.predicted.map((bar) => bar.date))
      const comparison = compareBars(prediction.predicted, actual, prediction.meta?.prevClose)
      prediction.actual = actual
      prediction.status = 'done'
      prediction.revealedAt = now
      prediction.completedAt = now
      db.updatePrediction(prediction)
      db.saveComparison({ predictionId: id, createdAt: now, ...comparison })
      return predictionDetail(db, id)
    }
    db.updatePrediction(prediction)
    return predictionDetail(db, id)
  }

  const nextHorizon = body.horizon === undefined
    ? prediction.horizon
    : clampInt(body.horizon, prediction.horizon, 1, MAX_HORIZON)
  let targetDates = prediction.predicted.map((bar) => bar.date)
  if (body.targetDates !== undefined || body.startDate !== undefined) {
    targetDates = resolveFutureTargetDates(body.targetDates, body.startDate, nextHorizon)
  } else if (nextHorizon !== prediction.horizon) {
    throw httpError(400, 'predicted-required', '修改周期时需要同时提交预测值')
  }

  if (body.predicted !== undefined) {
    prediction.predicted = normalizePredictionBars(body.predicted, targetDates, true)
  } else if (targetDates.length === prediction.predicted.length) {
    prediction.predicted = prediction.predicted.map((bar, index) => ({ ...bar, date: targetDates[index] ?? '' }))
  } else {
    throw httpError(400, 'predicted-required', '修改目标日期时需要同时提交预测值')
  }

  const bounds = dateBounds(targetDates)
  prediction.horizon = nextHorizon
  prediction.targetStart = bounds.start
  prediction.targetEnd = bounds.end
  prediction.dueAt = bounds.end
  if (wantsComplete) {
    prediction.status = bounds.end !== null && bounds.end <= todayString() ? 'due' : 'awaiting'
  } else if (prediction.status !== 'drawing') {
    prediction.status = bounds.end !== null && bounds.end <= todayString() ? 'due' : 'awaiting'
  }
  db.updatePrediction(prediction)
  return predictionDetail(db, id)
}

function fillActual(db, id, body) {
  const prediction = db.prediction(id)
  if (prediction === undefined) throw httpError(404, 'not-found', '预测记录不存在')
  if (prediction.status === 'done') throw httpError(409, 'already-done', '这条记录已经填过实际值了')
  const targetDates = prediction.predicted.map((bar) => bar.date)
  const actual = normalizePredictionBars(body.actual, targetDates, true)
  const comparison = compareBars(prediction.predicted, actual, prediction.meta?.prevClose)
  const now = Date.now()
  prediction.actual = actual
  prediction.status = 'done'
  prediction.completedAt = now
  prediction.revealedAt = prediction.revealedAt ?? now
  db.updatePrediction(prediction)
  db.saveComparison({ predictionId: id, createdAt: now, ...comparison })
  return predictionDetail(db, id)
}

function predictionDetail(db, id) {
  db.refreshDue(todayString())
  const prediction = db.prediction(id)
  if (prediction === undefined) throw httpError(404, 'not-found', '预测记录不存在')
  const dataset = prediction.datasetId === ''
    ? null
    : db.dataset(prediction.datasetId) ?? null
  const context = prediction.contextEnd === null || prediction.symbol === ''
    ? []
    : db.bars(prediction.symbol, {
        from: prediction.contextStart ?? '0000-01-01',
        to: prediction.contextEnd,
        limit: 160,
        order: 'asc',
      })
  return { prediction, dataset, context, today: todayString() }
}

/* --------------------------------------------------------------- actual */

function actualForBars(db, symbol, dates) {
  const first = dates[0]
  const last = dates[dates.length - 1]
  const bars = db.bars(symbol, { from: first, to: last, limit: dates.length + 20, order: 'asc' })
  const byDate = new Map(bars.map((bar) => [bar.date, bar]))
  const missing = dates.filter((date) => !byDate.has(date))
  if (missing.length > 0) {
    throw Object.assign(
      httpError(409, 'actual-missing', `缺少 ${missing.length} 根实际数据，请先导入后再揭晓`),
      { details: { missing } },
    )
  }
  return dates.map((date) => {
    const bar = byDate.get(date)
    return { date: bar.date, open: bar.open, high: bar.high, low: bar.low, close: bar.close }
  })
}

/* -------------------------------------------------------------- import */

function parseImport(body) {
  const filename = String(body.filename ?? 'data.csv').slice(0, 200)
  const raw = String(body.data ?? '')
  const base64 = raw.includes(',') ? raw.slice(raw.indexOf(',') + 1) : raw
  let buffer
  try {
    buffer = Buffer.from(base64, 'base64')
  } catch {
    throw httpError(400, 'invalid-file', '文件内容无法解码')
  }
  if (buffer.length === 0) throw httpError(400, 'empty-file', '文件是空的')
  if (buffer.length > 64 * 1024 * 1024) throw httpError(413, 'file-too-large', '文件超过 64MB')
  const table = (() => {
    try {
      return parseTabular(buffer, filename)
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      throw httpError(422, 'parse-failed', `文件解析失败：${detail}`)
    }
  })()
  return { filename, buffer, table }
}

function confirmImport(db, imports, body) {
  if (Array.isArray(body.bars)) {
    return writeDataset(db, {
      symbol: body.symbol,
      bars: body.bars,
      source: body.source === 'ocr' ? 'ocr' : body.source === 'manual' ? 'manual' : 'ocr',
      name: body.name,
      conflictMode: body.conflictMode === 'overwrite' ? 'overwrite' : 'skip',
      keepOriginal: body.keepOriginal === true,
      original: body.original,
    })
  }

  const entry = imports.get(String(body.importId ?? ''))
  if (entry === undefined) throw httpError(404, 'import-expired', '解析结果已过期，请重新上传文件')
  const mapping = validateMapping(body.mapping, entry.table)
  const defaultSymbol = body.symbol !== undefined && String(body.symbol).trim() !== ''
    ? requiredSymbol(body.symbol)
    : entry.table.suggestedSymbol
  if (defaultSymbol === '') throw httpError(400, 'symbol-required', '请填写标的代码')

  const start = entry.table.headerRow >= 0 ? 1 : 0
  const bars = []
  const errors = []
  let invalid = 0

  for (let index = start; index < entry.table.rows.length; index += 1) {
    const row = entry.table.rows[index]
    const date = normalizeDate(row[mapping.date])
    if (date === null) {
      invalid += 1
      if (errors.length < 12) errors.push(`第 ${index + 1} 行日期无法识别：${String(row[mapping.date] ?? '')}`)
      continue
    }
    const price = {}
    let bad = false
    for (const field of PRICE_FIELDS) {
      const value = cellNumber(row[mapping[field]])
      if (value === null || value <= 0) {
        bad = true
        break
      }
      price[field] = round2(value)
    }
    if (bad) {
      invalid += 1
      if (errors.length < 12) errors.push(`第 ${index + 1} 行四个价格不完整`)
      continue
    }
    if (!validOhlc(price)) {
      invalid += 1
      if (errors.length < 12) errors.push(`第 ${index + 1} 行 high/low 与 open/close 矛盾`)
      continue
    }
    const symbol = mapping.symbol >= 0 ? String(row[mapping.symbol] ?? '').trim() : defaultSymbol
    if (symbol === '') {
      invalid += 1
      continue
    }
    bars.push({
      symbol,
      date,
      ...price,
      volume: mapping.volume >= 0 ? cellNumber(row[mapping.volume]) : null,
    })
  }

  if (bars.length === 0) {
    throw Object.assign(httpError(422, 'no-valid-rows', '没有可写入的有效行'), { details: { errors, invalid } })
  }
  const symbols = new Set(bars.map((bar) => bar.symbol))
  if (symbols.size > 1) {
    throw httpError(422, 'multiple-symbols', `一次只能导入一个标的，检测到：${[...symbols].slice(0, 8).join('、')}`)
  }

  const dataset = writeDataset(db, {
    symbol: [...symbols][0],
    bars,
    source: entry.table.kind === 'xlsx' ? 'xlsx' : 'csv',
    name: body.name,
    conflictMode: body.conflictMode === 'overwrite' ? 'overwrite' : 'skip',
    keepOriginal: body.keepOriginal === true,
    original: body.keepOriginal === true
      ? { data: entry.buffer, filename: entry.filename, mime: mimeOf(entry.filename) }
      : undefined,
  })
  imports.delete(String(body.importId))
  return {
    ...dataset,
    invalid,
    errors,
    totalRows: entry.table.totalRows,
  }
}

function writeDataset(db, input) {
  const symbol = requiredSymbol(input.symbol)
  const conflictMode = input.conflictMode === 'overwrite' ? 'overwrite' : 'skip'
  const deduped = new Map()
  let duplicates = 0
  for (const raw of input.bars) {
    const bar = normalizeStoredBar(raw, symbol)
    if (bar === null) continue
    if (deduped.has(bar.date)) duplicates += 1
    deduped.set(bar.date, bar)
  }
  const normalized = [...deduped.values()].sort((left, right) => left.date.localeCompare(right.date))
  if (normalized.length === 0) throw httpError(422, 'no-valid-rows', '没有可写入的有效数据')

  const conflicts = []
  const fresh = []
  for (const bar of normalized) {
    if (db.barAt(symbol, bar.date) !== undefined) conflicts.push(bar.date)
    else fresh.push(bar)
  }
  const toWrite = conflictMode === 'overwrite' ? normalized : fresh
  if (toWrite.length === 0) {
    return {
      dataset: null,
      imported: 0,
      skipped: conflicts.length,
      conflicts: conflicts.length,
      conflictDates: conflicts.slice(0, 40),
      duplicates,
      message: '这些日期都已经有数据，已跳过；如需替换请选择覆盖',
    }
  }

  const datasetId = randomUUID()
  const createdAt = Date.now()
  const name = typeof input.name === 'string' && input.name.trim() !== ''
    ? input.name.trim().slice(0, 120)
    : `${symbol} · ${todayString()} 导入`
  const startDate = toWrite[0].date
  const endDate = toWrite[toWrite.length - 1].date
  db.createDataset({
    id: datasetId,
    symbol,
    name,
    source: input.source ?? 'csv',
    createdAt,
    startDate,
    endDate,
    barCount: toWrite.length,
    keepOriginal: input.keepOriginal === true,
    originalName: input.keepOriginal ? input.original?.filename ?? null : null,
    note: null,
  })
  const oldDatasetIds = new Set(toWrite.map((bar) => db.barAt(symbol, bar.date)?.datasetId).filter(Boolean))
  const result = db.insertBars(toWrite.map((bar) => ({ ...bar, datasetId })), conflictMode)
  db.refreshDatasetStats([datasetId, ...oldDatasetIds])

  if (input.keepOriginal === true && input.original?.data !== undefined) {
    const rawData = input.original.data
    const payload = typeof rawData === 'string'
      ? Buffer.from(rawData.includes(',') ? rawData.slice(rawData.indexOf(',') + 1) : rawData, 'base64')
      : Buffer.from(rawData)
    db.saveOriginal(datasetId, {
      filename: input.original.filename ?? null,
      mime: input.original.mime ?? mimeOf(input.original.filename ?? ''),
      data: payload,
    })
  }

  return {
    dataset: db.dataset(datasetId),
    imported: result.changed,
    skipped: conflictMode === 'overwrite' ? 0 : conflicts.length,
    overwritten: conflictMode === 'overwrite' ? conflicts.length : 0,
    conflicts: conflicts.length,
    conflictDates: conflicts.slice(0, 40),
    duplicates,
    invalid: 0,
    errors: [],
  }
}

function normalizeStoredBar(raw, fallbackSymbol) {
  if (raw === null || typeof raw !== 'object') return null
  const date = normalizeDate(raw.date)
  if (date === null) return null
  const price = {}
  for (const field of PRICE_FIELDS) {
    const value = cellNumber(raw[field])
    if (value === null || value <= 0) return null
    price[field] = round2(value)
  }
  if (!validOhlc(price)) return null
  return {
    symbol: String(raw.symbol ?? fallbackSymbol).trim() || fallbackSymbol,
    date,
    ...price,
    volume: cellNumber(raw.volume),
  }
}

function normalizedPreview(table, mapping) {
  const start = table.headerRow >= 0 ? 1 : 0
  const output = []
  for (let index = start; index < table.rows.length && output.length < 8; index += 1) {
    const row = table.rows[index]
    const date = mapping.date >= 0 ? normalizeDate(row[mapping.date]) : null
    const open = mapping.open >= 0 ? cellNumber(row[mapping.open]) : null
    const high = mapping.high >= 0 ? cellNumber(row[mapping.high]) : null
    const low = mapping.low >= 0 ? cellNumber(row[mapping.low]) : null
    const close = mapping.close >= 0 ? cellNumber(row[mapping.close]) : null
    output.push({ row: index + 1, date, open, high, low, close })
  }
  return output
}

function validateMapping(mapping, table) {
  if (mapping === null || typeof mapping !== 'object') {
    throw httpError(400, 'mapping-required', '请确认列映射')
  }
  const result = {}
  for (const field of ['date', 'open', 'high', 'low', 'close', 'volume', 'symbol']) {
    const value = Number(mapping[field])
    result[field] = Number.isInteger(value) && value >= 0 && value < table.columns.length ? value : -1
  }
  for (const field of ['date', 'open', 'high', 'low', 'close']) {
    if (result[field] === -1) throw httpError(400, 'mapping-incomplete', `请选择「${field}」对应的列`)
  }
  const required = [result.date, result.open, result.high, result.low, result.close]
  if (new Set(required).size !== required.length) {
    throw httpError(400, 'mapping-duplicate', '日期与四个价格不能映射到同一列')
  }
  return result
}

/* --------------------------------------------------------------- misc */

function applySettings(db, body) {
  const patch = {}
  if (typeof body.networkAssist === 'boolean') patch.networkAssist = body.networkAssist
  if (typeof body.keepOriginals === 'boolean') patch.keepOriginals = body.keepOriginals
  if (typeof body.ocrEndpoint === 'string') {
    const endpoint = body.ocrEndpoint.trim()
    if (endpoint !== '' && endpointOf(endpoint) === '') {
      throw httpError(400, 'invalid-endpoint', '服务地址需要是 http(s) 地址')
    }
    patch.ocrEndpoint = endpoint.slice(0, 500)
  }
  if (typeof body.ocrModel === 'string') patch.ocrModel = body.ocrModel.slice(0, 120)
  if (body.clearOcrKey === true) patch.ocrKey = ''
  else if (typeof body.ocrKey === 'string' && body.ocrKey.trim() !== '') patch.ocrKey = body.ocrKey.trim().slice(0, 500)
  db.saveSettings(patch)
}

function exportAll(db) {
  const datasets = db.datasets()
  const bars = {}
  for (const dataset of datasets) {
    bars[dataset.id] = db.allDatasetBars(dataset.id)
  }
  const settings = db.settings()
  delete settings.ocrKey
  return {
    format: 'yupan-export',
    version: 1,
    exportedAt: new Date().toISOString(),
    datasets,
    bars,
    predictions: db.allPredictions().map((prediction) => ({
      ...prediction,
      comparison: db.comparison(prediction.id) ?? null,
    })),
    settings,
  }
}

function clearData(db, body) {
  const symbol = body.symbol === undefined || String(body.symbol).trim() === ''
    ? null
    : requiredSymbol(body.symbol)
  const from = optionalDate(body.from)
  const to = optionalDate(body.to)
  if ((from === null) !== (to === null)) throw httpError(400, 'range-incomplete', '开始和结束日期要同时填写')
  if (from !== null && from > to) throw httpError(400, 'range-invalid', '开始日期不能晚于结束日期')
  db.clearBars({ symbol, from, to })
}

/* ----------------------------------------------------------- validation */

function normalizePredictionBars(input, expectedDates, allowEmptyDates = false) {
  if (!Array.isArray(input)) throw httpError(400, 'invalid-bars', '缺少预测数据')
  if (input.length !== expectedDates.length) {
    throw httpError(400, 'invalid-bars', `需要 ${expectedDates.length} 根，收到 ${input.length} 根`)
  }
  const result = []
  for (let index = 0; index < input.length; index += 1) {
    const raw = input[index]
    if (raw === null || typeof raw !== 'object') throw httpError(400, 'invalid-bars', `第 ${index + 1} 根格式不对`)
    const expected = expectedDates[index]
    let date = ''
    if (expected === '' && allowEmptyDates) {
      date = ''
    } else {
      date = normalizeDate(raw.date)
      if (date === null || date !== expected) {
        throw httpError(400, 'invalid-bars', `第 ${index + 1} 根日期与目标日期不一致`)
      }
    }
    const price = {}
    for (const field of PRICE_FIELDS) {
      const value = cellNumber(raw[field])
      if (value === null || value <= 0) throw httpError(400, 'invalid-bars', `第 ${index + 1} 根缺少 ${field}`)
      price[field] = round2(value)
    }
    if (!validOhlc(price)) {
      throw httpError(400, 'invalid-bars', `第 ${index + 1} 根 high/low 与 open/close 矛盾`)
    }
    result.push({ date, ...price })
  }
  return result
}

/** Future windows may be undated: empty strings mean "第 N 根". */
function resolveFutureTargetDates(input, startDate, horizon) {
  let dates
  if (Array.isArray(input) && input.length > 0) {
    if (input.length !== horizon) {
      throw httpError(400, 'invalid-target-dates', '目标日期数量与预测周期不一致')
    }
    dates = input.map((value) => {
      if (value === null || value === undefined || String(value).trim() === '') return ''
      const date = normalizeDate(value)
      if (date === null) throw httpError(400, 'invalid-target-dates', '目标日期格式不正确')
      return date
    })
  } else if (startDate !== undefined && startDate !== null && String(startDate).trim() !== '') {
    const start = normalizeDate(startDate)
    if (start === null) throw httpError(400, 'invalid-target-dates', '开始日期格式不正确')
    dates = weekdaysFrom(start, horizon)
  } else {
    dates = Array.from({ length: horizon }, () => '')
  }

  const real = dates.filter((date) => date !== '')
  const sorted = [...real].sort()
  if (sorted.join('|') !== real.join('|')) throw httpError(400, 'invalid-target-dates', '目标日期必须按时间升序')
  if (new Set(real).size !== real.length) throw httpError(400, 'invalid-target-dates', '目标日期不能重复')
  return dates
}

function weekdaysFrom(startDate, count) {
  const dates = []
  const cursor = parseDate(startDate)
  while (dates.length < count) {
    const day = cursor.getUTCDay()
    if (day !== 0 && day !== 6) dates.push(formatDate(cursor))
    cursor.setUTCDate(cursor.getUTCDate() + 1)
  }
  return dates
}

function dateBounds(dates) {
  const real = dates.filter((date) => date !== '')
  return {
    start: real[0] ?? null,
    end: real[real.length - 1] ?? null,
  }
}

function optionalLabel(value) {
  return String(value ?? '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 40)
}


function validOhlc(bar) {
  if (!(bar.high >= Math.max(bar.open, bar.close))) return false
  if (!(bar.low <= Math.min(bar.open, bar.close))) return false
  if (!(bar.low <= bar.high)) return false
  return true
}

function normalizeDateList(input) {
  if (!Array.isArray(input) || input.length === 0) throw httpError(400, 'invalid-target-dates', '缺少目标日期')
  const dates = input.map((value) => normalizeDate(value))
  if (dates.some((date) => date === null)) throw httpError(400, 'invalid-target-dates', '目标日期格式不正确')
  const sorted = [...dates].sort()
  if (sorted.join('|') !== dates.join('|')) throw httpError(400, 'invalid-target-dates', '目标日期必须按时间升序')
  if (new Set(dates).size !== dates.length) throw httpError(400, 'invalid-target-dates', '目标日期不能重复')
  return dates
}

function requiredSymbol(value) {
  const symbol = String(value ?? '').trim()
  if (symbol === '' || symbol.length > 40 || /[\u0000-\u001f]/.test(symbol)) {
    throw httpError(400, 'symbol-required', '请填写 1–40 个字符的标的代码')
  }
  return symbol
}

function optionalDate(value) {
  if (value === null || value === undefined || String(value).trim() === '') return null
  return normalizeDate(String(value))
}

function clampInt(value, fallback, minimum, maximum) {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.max(minimum, Math.min(maximum, Math.round(number)))
}

function round2(value) {
  return Math.round(value * 100) / 100
}

function lastClose(context) {
  const last = context[context.length - 1]
  return last !== undefined ? round2(last.close) : 100
}

function dayBefore(date) {
  const parsed = parseDate(date)
  parsed.setUTCDate(parsed.getUTCDate() - 1)
  return formatDate(parsed)
}

function laterDate(left, right) {
  return left > right ? left : right
}

function nextWeekdays(startDate, count) {
  const dates = []
  const cursor = parseDate(startDate)
  while (dates.length < count) {
    cursor.setUTCDate(cursor.getUTCDate() + 1)
    const day = cursor.getUTCDay()
    if (day !== 0 && day !== 6) dates.push(formatDate(cursor))
  }
  return dates
}

function parseDate(value) {
  const [year, month, day] = String(value).split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day))
}

function formatDate(date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`
}

function todayString() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

function mimeOf(filename) {
  const ext = String(filename ?? '').toLowerCase().split('.').pop()
  if (ext === 'png') return 'image/png'
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg'
  if (ext === 'webp') return 'image/webp'
  if (ext === 'xlsx') return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  if (ext === 'csv') return 'text/csv'
  return 'application/octet-stream'
}

/* ---------------------------------------------------------------- http */

function sameOrigin(req) {
  const origin = req.headers.origin
  if (origin === undefined) return true
  try {
    return new URL(origin).host === req.headers.host
  } catch {
    return false
  }
}

function isJson(req) {
  const type = req.headers['content-type']
  return typeof type === 'string' && type.split(';', 1)[0].trim().toLowerCase() === 'application/json'
}

function readJson(req) {
  if (!isJson(req)) {
    return Promise.reject(httpError(415, 'unsupported-media-type', '请求需要 application/json'))
  }
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        req.destroy()
        reject(httpError(413, 'body-too-large', '请求内容超过 72MB'))
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8')
      if (text.trim() === '') {
        resolve({})
        return
      }
      try {
        resolve(JSON.parse(text))
      } catch {
        reject(httpError(400, 'invalid-json', '请求内容不是有效 JSON'))
      }
    })
    req.on('error', reject)
  })
}

function sendJson(res, status, payload) {
  if (res.writableEnded) return
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  })
  res.end(body)
}

function sendDownload(res, payload) {
  const body = JSON.stringify(payload, null, 2)
  const stamp = todayString().replace(/-/g, '')
  res.writeHead(200, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'content-disposition': `attachment; filename="yupan-export-${stamp}.json"`,
    'cache-control': 'no-store',
  })
  res.end(body)
}

function httpError(status, code, detail) {
  return Object.assign(new Error(detail ?? code), { status, code })
}
