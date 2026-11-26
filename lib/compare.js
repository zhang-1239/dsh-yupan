/**
 * Bias comparison. No score, no rank, no cross-user comparison: every number
 * is the user's own prediction minus their own confirmed actual.
 */
const FIELDS = [
  { key: 'open', label: '开盘' },
  { key: 'high', label: '高点' },
  { key: 'low', label: '低点' },
  { key: 'close', label: '收盘' },
]

const FLAT_PCT = 0.15

function round(value, digits = 2) {
  if (!Number.isFinite(value)) return 0
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

function sign(value) {
  if (value > 0) return 1
  if (value < 0) return -1
  return 0
}

function mean(values) {
  if (values.length === 0) return 0
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

/**
 * @param {Array<{date:string,open:number,high:number,low:number,close:number}>} predicted
 * @param {Array<{date:string,open:number,high:number,low:number,close:number}>} actual
 * @param {number|undefined} prevClose close of the bar just before the target window
 */
export function compareBars(predicted, actual, prevClose) {
  const count = Math.min(predicted.length, actual.length)
  if (count === 0) throw new Error('没有可对比的数据')

  const actualCloses = actual.slice(0, count).map((bar) => bar.close)
  const avgActualClose = Math.max(0.000001, mean(actualCloses))
  const sums = Object.fromEntries(FIELDS.map((field) => [field.key, 0]))
  const absSums = Object.fromEntries(FIELDS.map((field) => [field.key, 0]))
  let predictedRange = 0
  let actualRange = 0
  let directionHits = 0
  let directionSamples = 0

  for (let index = 0; index < count; index += 1) {
    const p = predicted[index]
    const a = actual[index]
    for (const field of FIELDS) {
      const diff = Number(p[field.key]) - Number(a[field.key])
      sums[field.key] += diff
      absSums[field.key] += Math.abs(diff)
    }
    predictedRange += Math.max(0, Number(p.high) - Number(p.low))
    actualRange += Math.max(0, Number(a.high) - Number(a.low))

    const previous = index === 0 ? Number(prevClose ?? a.open) : Number(actual[index - 1].close)
    const predictedPrevious = index === 0 ? Number(prevClose ?? p.open) : Number(predicted[index - 1].close)
    const predictedDirection = sign(Number(p.close) - predictedPrevious)
    const actualDirection = sign(Number(a.close) - previous)
    if (predictedDirection !== 0 && actualDirection !== 0) {
      directionSamples += 1
      if (predictedDirection === actualDirection) directionHits += 1
    }
  }

  const direction = {}
  for (const field of FIELDS) {
    const signed = sums[field.key] / count
    const pct = (signed / avgActualClose) * 100
    direction[field.key] = {
      mean: round(signed),
      pct: round(pct, 3),
      mae: round(absSums[field.key] / count),
      label: Math.abs(pct) <= FLAT_PCT ? '基本持平' : pct > 0 ? '偏高' : '偏低',
    }
  }

  const overallBiasPct = mean(FIELDS.map((field) => direction[field.key].pct))
  const rangeRatio = actualRange === 0 ? 1 : predictedRange / actualRange
  const closeDirectionAccuracy = directionSamples === 0 ? null : directionHits / directionSamples
  const mape = (mean(FIELDS.map((field) => absSums[field.key] / count)) / avgActualClose) * 100

  const highPct = direction.high.pct
  const lowPct = direction.low.pct
  const openPct = direction.open.pct
  const closePct = direction.close.pct
  const tags = []

  if (overallBiasPct > 0.3) {
    tags.push({ key: 'over-high', label: '系统性高估型', detail: `四项平均偏高 ${round(overallBiasPct, 2)}%` })
  } else if (overallBiasPct < -0.3) {
    tags.push({ key: 'under-high', label: '系统性低估型', detail: `四项平均偏低 ${round(Math.abs(overallBiasPct), 2)}%` })
  }

  if (rangeRatio < 0.75) {
    tags.push({ key: 'range-under', label: '波动低估型', detail: `预测振幅只有实际的 ${Math.round(rangeRatio * 100)}%` })
  } else if (rangeRatio > 1.3) {
    tags.push({ key: 'range-over', label: '波动高估型', detail: `预测振幅是实际的 ${Math.round(rangeRatio * 100)}%` })
  }

  if (Math.abs(openPct) <= FLAT_PCT && Math.abs(closePct) >= 0.4) {
    tags.push({ key: 'open-good-close-off', label: '开盘准收盘不准型', detail: `开盘偏差 ${round(openPct, 2)}%，收盘偏差 ${round(closePct, 2)}%` })
  } else if (Math.abs(closePct) <= FLAT_PCT && Math.abs(openPct) >= 0.4) {
    tags.push({ key: 'close-good-open-off', label: '收盘准开盘不准型', detail: `收盘偏差 ${round(closePct, 2)}%，开盘偏差 ${round(openPct, 2)}%` })
  }

  if (highPct > 0.35 && lowPct < -0.35) {
    tags.push({ key: 'range-wide', label: '区间外扩型', detail: '高点偏高、低点偏低' })
  } else if (highPct < -0.35 && lowPct > 0.35) {
    tags.push({ key: 'range-narrow', label: '区间收窄型', detail: '高点偏低、低点偏高' })
  }

  if (closeDirectionAccuracy !== null && count >= 3 && closeDirectionAccuracy < 0.4) {
    tags.push({ key: 'direction-flip', label: '方向反转型', detail: `收盘方向命中 ${Math.round(closeDirectionAccuracy * 100)}%` })
  }

  if (tags.length === 0) {
    tags.push({ key: 'steady', label: '偏差稳定型', detail: '四项偏差都在 0.3% 以内，振幅接近实际' })
  }

  const headlineParts = []
  for (const field of FIELDS) {
    const item = direction[field.key]
    if (item.label !== '基本持平') headlineParts.push(`${field.label}平均${item.label} ${Math.abs(item.pct).toFixed(2)}%`)
  }
  if (headlineParts.length === 0) headlineParts.push('四项价格都接近实际')
  headlineParts.push(rangeRatio < 0.9 ? '振幅偏小' : rangeRatio > 1.1 ? '振幅偏大' : '振幅接近')

  return {
    direction,
    magnitude: {
      mae: Object.fromEntries(FIELDS.map((field) => [field.key, round(absSums[field.key] / count)])),
      mape: round(mape, 2),
      meanAbs: round(mean(FIELDS.map((field) => absSums[field.key] / count))),
      predictedRange: round(predictedRange / count),
      actualRange: round(actualRange / count),
      rangeRatio: round(rangeRatio, 3),
      avgActualClose: round(avgActualClose),
    },
    tags: tags.slice(0, 4),
    summary: {
      headline: headlineParts.join('，'),
      barCount: count,
      closeDirectionAccuracy: closeDirectionAccuracy === null ? null : round(closeDirectionAccuracy * 100, 1),
      overallBiasPct: round(overallBiasPct, 2),
      flatThresholdPct: FLAT_PCT,
    },
  }
}

/** Personal cumulative profile; comparisons come only from this database. */
export function aggregateProfile(comparisons) {
  const total = comparisons.length
  if (total === 0) {
    return {
      total: 0,
      tags: [],
      direction: {},
      rangeRatio: null,
      closeDirectionAccuracy: null,
      recent: [],
      byMode: { blind: 0, future: 0 },
    }
  }

  const fieldSums = Object.fromEntries(FIELDS.map((field) => [field.key, 0]))
  let rangeRatioSum = 0
  let directionSum = 0
  let directionCount = 0
  const tagCounts = new Map()
  const byMode = { blind: 0, future: 0 }

  for (const comparison of comparisons) {
    if (byMode[comparison.mode] !== undefined) byMode[comparison.mode] += 1
    for (const field of FIELDS) {
      const pct = comparison.direction?.[field.key]?.pct
      if (Number.isFinite(pct)) fieldSums[field.key] += pct
    }
    if (Number.isFinite(comparison.magnitude?.rangeRatio)) rangeRatioSum += comparison.magnitude.rangeRatio
    const accuracy = comparison.summary?.closeDirectionAccuracy
    if (Number.isFinite(accuracy)) {
      directionSum += accuracy
      directionCount += 1
    }
    for (const tag of comparison.tags ?? []) {
      const current = tagCounts.get(tag.label) ?? { label: tag.label, count: 0 }
      current.count += 1
      tagCounts.set(tag.label, current)
    }
  }

  const direction = {}
  for (const field of FIELDS) {
    const pct = fieldSums[field.key] / total
    direction[field.key] = {
      pct: round(pct, 2),
      label: Math.abs(pct) <= FLAT_PCT ? '基本持平' : pct > 0 ? '偏高' : '偏低',
    }
  }

  const tags = [...tagCounts.values()]
    .map((item) => ({ ...item, share: round((item.count / total) * 100, 1) }))
    .sort((left, right) => right.count - left.count || left.label.localeCompare(right.label))
    .slice(0, 8)

  return {
    total,
    tags,
    direction,
    rangeRatio: round(rangeRatioSum / total, 3),
    closeDirectionAccuracy: directionCount === 0 ? null : round(directionSum / directionCount, 1),
    byMode,
    recent: comparisons.slice(0, 8).map((comparison) => ({
      predictionId: comparison.predictionId,
      symbol: comparison.symbol,
      createdAt: comparison.createdAt,
      tags: (comparison.tags ?? []).map((tag) => tag.label),
      headline: comparison.summary?.headline ?? '',
    })),
  }
}

export { FIELDS }
