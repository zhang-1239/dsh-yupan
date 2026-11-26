/**
 * Optional network assistance. It is only an input aid: the browser shows every
 * candidate value and the user confirms or corrects it before anything is
 * written. No market-data endpoint is ever contacted.
 */

const FIELDS = ['date', 'open', 'high', 'low', 'close', 'volume', 'symbol']

function endpointOf(value) {
  const text = String(value ?? '').trim()
  if (text === '') return ''
  let url
  try {
    url = new URL(text)
  } catch {
    return ''
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return ''
  if (/\/chat\/completions\/?$/.test(url.pathname)) return url.toString()
  if (/\/v1\/?$/.test(url.pathname)) return `${url.origin}${url.pathname.replace(/\/$/, '')}/chat/completions`
  return `${url.origin}${url.pathname.replace(/\/$/, '')}/v1/chat/completions`
}

function requireReady(settings) {
  if (!settings.networkAssist) {
    throw Object.assign(new Error('联网识别已关闭，请在设置里开启后再试'), { code: 'network-disabled' })
  }
  const endpoint = endpointOf(settings.ocrEndpoint)
  if (endpoint === '') {
    throw Object.assign(new Error('尚未配置联网识别服务地址'), { code: 'ocr-not-configured' })
  }
  return endpoint
}

async function chat(endpoint, settings, messages, signal) {
  const headers = { 'content-type': 'application/json' }
  if (typeof settings.ocrKey === 'string' && settings.ocrKey.trim() !== '') {
    headers.authorization = `Bearer ${settings.ocrKey.trim()}`
  }
  const body = {
    model: typeof settings.ocrModel === 'string' && settings.ocrModel.trim() !== ''
      ? settings.ocrModel.trim()
      : 'gpt-4o-mini',
    temperature: 0,
    messages,
  }
  let response
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: signal ?? AbortSignal.timeout(60000),
    })
  } catch (error) {
    throw Object.assign(new Error(`联网服务连接失败：${error instanceof Error ? error.message : String(error)}`), {
      code: 'network-failed',
    })
  }
  const text = await response.text()
  if (!response.ok) {
    throw Object.assign(new Error(`联网服务返回 ${response.status}：${text.slice(0, 300)}`), { code: 'network-failed' })
  }
  let payload
  try {
    payload = JSON.parse(text)
  } catch {
    throw Object.assign(new Error('联网服务没有返回 JSON'), { code: 'network-failed' })
  }
  const content = payload?.choices?.[0]?.message?.content
  if (typeof content !== 'string' || content.trim() === '') {
    throw Object.assign(new Error('联网服务没有返回可用的文本'), { code: 'network-failed' })
  }
  return content
}

function extractJson(text) {
  const cleaned = String(text).replace(/```(?:json)?/gi, '').trim()
  const start = cleaned.indexOf('{')
  const end = cleaned.lastIndexOf('}')
  if (start === -1 || end === -1 || end <= start) return null
  try {
    return JSON.parse(cleaned.slice(start, end + 1))
  } catch {
    return null
  }
}

export async function recognizeImage(dataUrl, settings) {
  const endpoint = requireReady(settings)
  const content = await chat(endpoint, settings, [
    {
      role: 'system',
      content: '你是数据录入助手。只提取图中能明确读出的 K 线数值，不猜测、不补全。输出严格 JSON，不要 markdown。',
    },
    {
      role: 'user',
      content: [
        {
          type: 'text',
          text: '请从这张 K 线截图里逐根提取：日期（读不出就留空）、开盘、最高、最低、收盘。只输出 JSON：{"bars":[{"date":"YYYY-MM-DD","open":0,"high":0,"low":0,"close":0}],"warnings":["看不清的地方"]}。看不清的数字不要猜，直接写进 warnings。',
        },
        { type: 'image_url', image_url: { url: dataUrl } },
      ],
    },
  ])
  const parsed = extractJson(content)
  if (parsed === null || !Array.isArray(parsed.bars)) {
    throw Object.assign(new Error('识别结果不是可用的 JSON，未写入任何数据'), {
      code: 'ocr-unreadable',
      detail: content.slice(0, 500),
    })
  }
  const sourceBars = parsed.bars
  const bars = sourceBars
    .map((bar) => ({
      date: typeof bar?.date === 'string' ? bar.date : '',
      open: Number(bar?.open),
      high: Number(bar?.high),
      low: Number(bar?.low),
      close: Number(bar?.close),
    }))
    .filter((bar) => ['open', 'high', 'low', 'close'].every((key) => Number.isFinite(bar[key])))
  const warnings = Array.isArray(parsed.warnings) ? parsed.warnings.map(String).slice(0, 20) : []
  if (sourceBars.length !== bars.length) {
    warnings.push(`有 ${sourceBars.length - bars.length} 根数值不完整，已跳过，请对照截图手动补上`)
  }
  return { bars, warnings }
}

export async function suggestMapping(headers, samples, settings) {
  const endpoint = requireReady(settings)
  const content = await chat(endpoint, settings, [
    {
      role: 'system',
      content: '你是表格字段映射助手。只根据给出的列名和样例行判断列含义，输出严格 JSON。',
    },
    {
      role: 'user',
      content: `列名（从 0 开始编号）：${JSON.stringify(headers)}\n样例行：${JSON.stringify(samples)}\n请把 date/open/high/low/close/volume/symbol 映射到列号，未知为 -1。只输出 {"mapping":{"date":0,"open":1,"high":2,"low":3,"close":4,"volume":-1,"symbol":-1},"notes":[]}`,
    },
  ])
  const parsed = extractJson(content)
  if (parsed === null || typeof parsed.mapping !== 'object' || parsed.mapping === null) {
    throw Object.assign(new Error('联网映射结果不可用，请手动选择列'), { code: 'ai-map-unreadable' })
  }
  const mapping = {}
  for (const field of FIELDS) {
    const value = Number(parsed.mapping[field])
    mapping[field] = Number.isInteger(value) && value >= 0 && value < headers.length ? value : -1
  }
  return {
    mapping,
    notes: Array.isArray(parsed.notes) ? parsed.notes.map(String).slice(0, 10) : [],
  }
}

export { endpointOf }
