/**
 * Deterministic CSV/XLSX reading. Nothing here calls the network: the file is
 * parsed locally, and the browser then asks the user to confirm the mapping
 * before a single row is written.
 */
import { inflateRawSync } from 'node:zlib'

const MAX_ROWS = 100000
const MAX_COLUMNS = 200

const DATE_NAMES = ['日期', '时间', '交易日', '交易日期', 'date', 'time', 'datetime', 'trade_date', 'tradedate', 'day']
const OPEN_NAMES = ['开盘', '开盘价', '开', 'open', 'o', 'opening', 'open_price']
const HIGH_NAMES = ['最高', '最高价', '高', 'high', 'h', 'max', 'highest', 'high_price']
const LOW_NAMES = ['最低', '最低价', '低', 'low', 'l', 'min', 'lowest', 'low_price']
const CLOSE_NAMES = ['收盘', '收盘价', '收', 'close', 'c', 'closing', 'last', 'close_price']
const VOLUME_NAMES = ['成交量', '成交额', '量', 'volume', 'vol', 'v', 'turnover']
const SYMBOL_NAMES = ['代码', '证券代码', '股票代码', '标的', '品种', 'symbol', 'ticker', 'code', 'stock_code']

const FIELD_NAMES = {
  date: DATE_NAMES,
  open: OPEN_NAMES,
  high: HIGH_NAMES,
  low: LOW_NAMES,
  close: CLOSE_NAMES,
  volume: VOLUME_NAMES,
  symbol: SYMBOL_NAMES,
}

function normalizeLabel(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[（(].*?[）)]/g, '')
    .replace(/[\s_\-./\\:：]/g, '')
    .trim()
}

function unescapeXml(text) {
  return String(text)
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

export function decodeText(buffer) {
  let bytes = buffer
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes.subarray(2))
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes.subarray(2))
  }
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    bytes = bytes.subarray(3)
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    try {
      return new TextDecoder('gbk').decode(bytes)
    } catch {
      return bytes.toString('utf8')
    }
  }
}

export function normalizeDate(value) {
  if (value === null || value === undefined || value === '') return null
  if (value instanceof Date && !Number.isNaN(value.getTime())) return formatDate(value)
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null
    if (value >= 1 && value < 100000) {
      const ms = Date.UTC(1899, 11, 30) + Math.round(value) * 86400000
      return formatDate(new Date(ms))
    }
    return null
  }
  const text = String(value).trim()
  if (text === '') return null
  let match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T].*)?$/.exec(text)
  if (match !== null) return safeDate(Number(match[1]), Number(match[2]), Number(match[3]))
  match = /^(\d{4})年(\d{1,2})月(\d{1,2})日?$/.exec(text)
  if (match !== null) return safeDate(Number(match[1]), Number(match[2]), Number(match[3]))
  match = /^(\d{8})$/.exec(text)
  if (match !== null) {
    return safeDate(Number(text.slice(0, 4)), Number(text.slice(4, 6)), Number(text.slice(6, 8)))
  }
  match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?:[ T].*)?$/.exec(text)
  if (match !== null) {
    const first = Number(match[1])
    const second = Number(match[2])
    if (first > 12) return safeDate(Number(match[3]), second, first)
    return safeDate(Number(match[3]), first, second)
  }
  match = /^(\d{4})[-/.](\d{1,2})$/.exec(text)
  if (match !== null) return safeDate(Number(match[1]), Number(match[2]), 1)
  const parsed = Date.parse(text)
  if (!Number.isNaN(parsed)) return formatDate(new Date(parsed))
  return null
}

function safeDate(year, month, day) {
  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) return null
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  return formatDate(date)
}

function formatDate(date) {
  const year = date.getUTCFullYear()
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  const day = String(date.getUTCDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function cellNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (value === null || value === undefined) return null
  const text = String(value).trim().replace(/[,\s¥$€£]/g, '')
  if (text === '' || text === '-' || text === '--') return null
  const number = Number(text)
  return Number.isFinite(number) ? number : null
}

export function parseTabular(buffer, filename = 'data.csv') {
  const ext = String(filename).toLowerCase().split('.').pop()
  if (ext === 'xlsx' || ext === 'xlsm') return parseXlsx(buffer, filename)
  if (ext === 'csv' || ext === 'tsv' || ext === 'txt') {
    return parseCsv(buffer, filename, ext === 'tsv' ? '\t' : undefined)
  }
  throw Object.assign(new Error('只支持 .csv、.xlsx 文件；.xls 请先另存为 .xlsx'), { code: 'unsupported-file' })
}

function parseCsv(buffer, filename, forcedDelimiter) {
  const text = decodeText(buffer).replace(/\r\n?/g, '\n')
  const delimiter = forcedDelimiter ?? detectDelimiter(text)
  const matrix = parseDelimited(text, delimiter)
  return finalizeTable(matrix, {
    kind: 'csv',
    sheetName: null,
    warnings: [],
    suggestedSymbol: symbolFromFilename(filename),
  })
}

function detectDelimiter(text) {
  const candidates = [',', ';', '\t', '|']
  const head = text.split(/\r?\n/).slice(0, 20).filter((line) => line.trim() !== '').join('\n')
  let best = ','
  let bestCount = -1
  for (const candidate of candidates) {
    let count = 0
    let quoted = false
    for (let index = 0; index < head.length; index += 1) {
      const char = head[index]
      if (char === '"') quoted = !quoted
      else if (!quoted && char === candidate) count += 1
    }
    if (count > bestCount) {
      best = candidate
      bestCount = count
    }
  }
  return best
}

function parseDelimited(text, delimiter) {
  const rows = []
  let row = []
  let field = ''
  let quoted = false
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"'
          index += 1
        } else {
          quoted = false
        }
      } else {
        field += char
      }
      continue
    }
    if (char === '"') {
      quoted = true
    } else if (char === delimiter) {
      row.push(field)
      field = ''
    } else if (char === '\n') {
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else if (char === '\r') {
      // handled by the following \n
    } else {
      field += char
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field)
    rows.push(row)
  }
  return rows
}

function symbolFromFilename(filename) {
  const base = String(filename ?? '').replace(/\.[^.]+$/, '')
  const match = /(?:^|[_\-\s])((?:[A-Z]{1,5}|\d{5,6})(?:[.\-][A-Z]{2})?)(?:$|[_\-\s])/i.exec(base)
  if (match !== null) return match[1].toUpperCase()
  const cleaned = base.replace(/(?:日线|周线|月线|行情|数据|k线|K线|history|daily|data)/gi, '').replace(/[_\-.\s]+/g, '')
  return cleaned.length > 0 && cleaned.length <= 24 ? cleaned : ''
}

function finalizeTable(rawRows, meta) {
  const rows = []
  for (const raw of rawRows) {
    if (!Array.isArray(raw)) continue
    const cells = raw.slice(0, MAX_COLUMNS)
    if (cells.some((cell) => String(cell ?? '').trim() !== '')) rows.push(cells)
    if (rows.length >= MAX_ROWS) {
      meta.warnings.push(`文件超过 ${MAX_ROWS} 行，只读取前 ${MAX_ROWS} 行`)
      break
    }
  }
  if (rows.length === 0) {
    throw Object.assign(new Error('文件里没有读到任何数据行'), { code: 'empty-file' })
  }
  const width = Math.min(MAX_COLUMNS, Math.max(...rows.map((row) => row.length)))
  for (const row of rows) {
    while (row.length < width) row.push('')
  }
  const header = rows[0] ?? []
  const hasHeader = detectHeaderRow(header)
  const columns = []
  for (let index = 0; index < width; index += 1) {
    const label = hasHeader ? String(header[index] ?? '').trim() : ''
    columns.push({
      index,
      label: label === '' ? `列${index + 1}` : label,
      key: `c${index}`,
    })
  }
  const seen = new Map()
  for (const column of columns) {
    const count = seen.get(column.label) ?? 0
    seen.set(column.label, count + 1)
    if (count > 0) column.label = `${column.label} (${count + 1})`
  }
  return {
    kind: meta.kind,
    sheetName: meta.sheetName,
    rows,
    columns,
    headerRow: hasHeader ? 0 : -1,
    totalRows: hasHeader ? rows.length - 1 : rows.length,
    warnings: meta.warnings,
    suggestedSymbol: meta.suggestedSymbol ?? '',
  }
}

function detectHeaderRow(row) {
  const cells = row.map((cell) => String(cell ?? '').trim()).filter((cell) => cell !== '')
  if (cells.length < 2) return false
  const dates = cells.filter((cell) => normalizeDate(cell) !== null).length
  const numbers = cells.filter((cell) => cellNumber(cell) !== null).length
  return !(dates >= 1 && numbers >= 2)
}

/** Suggest a column mapping from labels first, content second. */
export function guessMapping(table) {
  const mapping = { date: -1, open: -1, high: -1, low: -1, close: -1, volume: -1, symbol: -1 }
  const used = new Set()
  const labels = table.columns.map((column) => normalizeLabel(column.label))
  const dataRows = table.rows.slice(table.headerRow >= 0 ? 1 : 0, (table.headerRow >= 0 ? 1 : 0) + 80)

  for (const field of Object.keys(FIELD_NAMES)) {
    const synonyms = FIELD_NAMES[field]
    let found = -1
    for (let index = 0; index < labels.length; index += 1) {
      if (used.has(index)) continue
      const label = labels[index]
      if (label === '') continue
      if (synonyms.some((name) => label === normalizeLabel(name))) {
        found = index
        break
      }
    }
    if (found === -1) {
      for (let index = 0; index < labels.length; index += 1) {
        if (used.has(index)) continue
        const label = labels[index]
        if (synonyms.some((name) => label.includes(normalizeLabel(name)))) {
          found = index
          break
        }
      }
    }
    if (found !== -1) {
      mapping[field] = found
      used.add(found)
    }
  }

  if (mapping.date === -1) {
    for (let index = 0; index < table.columns.length; index += 1) {
      if (used.has(index)) continue
      const values = dataRows.map((row) => row[index]).filter((value) => String(value ?? '').trim() !== '')
      if (values.length === 0) continue
      const hits = values.filter((value) => normalizeDate(value) !== null).length
      if (hits / values.length >= 0.6) {
        mapping.date = index
        used.add(index)
        break
      }
    }
  }

  const priceFields = ['open', 'high', 'low', 'close']
  if (priceFields.every((field) => mapping[field] === -1)) {
    const numericColumns = []
    for (let index = 0; index < table.columns.length; index += 1) {
      if (used.has(index)) continue
      const values = dataRows.map((row) => row[index]).filter((value) => String(value ?? '').trim() !== '')
      if (values.length === 0) continue
      const hits = values.filter((value) => cellNumber(value) !== null).length
      if (hits / values.length >= 0.8) numericColumns.push(index)
    }
    if (numericColumns.length >= 4) {
      priceFields.forEach((field, offset) => {
        mapping[field] = numericColumns[offset]
        used.add(numericColumns[offset])
      })
    }
  }

  const missing = ['date', 'open', 'high', 'low', 'close'].filter((field) => mapping[field] === -1)
  const confidence = Math.round(((7 - missing.length) / 7) * 100)
  return { mapping, missing, confidence }
}

/* ------------------------------------------------------------------ xlsx */

function parseXlsx(buffer, filename) {
  const entries = readZip(buffer)
  const shared = readSharedStrings(buffer, entries)
  const sheet = firstSheet(buffer, entries)
  const rows = readSheet(sheet.xml, shared)
  return finalizeTable(rows, {
    kind: 'xlsx',
    sheetName: sheet.name,
    warnings: [],
    suggestedSymbol: symbolFromFilename(filename),
  })
}

function readZip(buffer) {
  const end = findEndOfCentralDirectory(buffer)
  if (end === -1) throw Object.assign(new Error('不是有效的 xlsx（zip）文件'), { code: 'invalid-xlsx' })
  const count = buffer.readUInt16LE(end + 10)
  const centralOffset = buffer.readUInt32LE(end + 16)
  const entries = new Map()
  let pointer = centralOffset
  for (let index = 0; index < count; index += 1) {
    if (pointer + 46 > buffer.length || buffer.readUInt32LE(pointer) !== 0x02014b50) break
    const method = buffer.readUInt16LE(pointer + 10)
    const compressedSize = buffer.readUInt32LE(pointer + 20)
    const nameLength = buffer.readUInt16LE(pointer + 28)
    const extraLength = buffer.readUInt16LE(pointer + 30)
    const commentLength = buffer.readUInt16LE(pointer + 32)
    const localOffset = buffer.readUInt32LE(pointer + 42)
    const name = buffer.subarray(pointer + 46, pointer + 46 + nameLength).toString('utf8')
    entries.set(name.replace(/\\/g, '/'), { method, compressedSize, localOffset })
    pointer += 46 + nameLength + extraLength + commentLength
  }
  return entries
}

function findEndOfCentralDirectory(buffer) {
  if (buffer.length < 22) return -1
  const minimum = Math.max(0, buffer.length - 65557)
  for (let index = buffer.length - 22; index >= minimum; index -= 1) {
    if (buffer.readUInt32LE(index) === 0x06054b50) return index
  }
  return -1
}

function readEntry(buffer, entry) {
  const offset = entry.localOffset
  if (offset + 30 > buffer.length || buffer.readUInt32LE(offset) !== 0x04034b50) {
    throw Object.assign(new Error('xlsx 内部结构损坏'), { code: 'invalid-xlsx' })
  }
  const nameLength = buffer.readUInt16LE(offset + 26)
  const extraLength = buffer.readUInt16LE(offset + 28)
  const start = offset + 30 + nameLength + extraLength
  const compressed = buffer.subarray(start, start + entry.compressedSize)
  if (entry.method === 0) return compressed
  if (entry.method === 8) return inflateRawSync(compressed, { maxOutputLength: 64 * 1024 * 1024 })
  throw Object.assign(new Error(`xlsx 使用了不支持的压缩方式 ${entry.method}`), { code: 'invalid-xlsx' })
}

function readSharedStrings(buffer, entries) {
  const entry = entries.get('xl/sharedStrings.xml')
  if (entry === undefined) return []
  const xml = readEntry(buffer, entry).toString('utf8')
  const values = []
  const itemPattern = /<si\b[^>]*>([\s\S]*?)<\/si>/g
  let match
  while ((match = itemPattern.exec(xml)) !== null) {
    const texts = []
    const textPattern = /<t\b[^>]*>([\s\S]*?)<\/t>/g
    let textMatch
    while ((textMatch = textPattern.exec(match[1])) !== null) texts.push(unescapeXml(textMatch[1]))
    values.push(texts.join(''))
  }
  return values
}

function firstSheet(buffer, entries) {
  const rels = new Map()
  const relsEntry = entries.get('xl/_rels/workbook.xml.rels')
  if (relsEntry !== undefined) {
    const xml = readEntry(buffer, relsEntry).toString('utf8')
    const pattern = /<Relationship\b([^>]*)\/?>/g
    let match
    while ((match = pattern.exec(xml)) !== null) {
      const id = /\bId="([^"]+)"/.exec(match[1])?.[1]
      const target = /\bTarget="([^"]+)"/.exec(match[1])?.[1]
      if (id && target) rels.set(id, target)
    }
  }
  let name = ''
  let target = ''
  const workbookEntry = entries.get('xl/workbook.xml')
  if (workbookEntry !== undefined) {
    const xml = readEntry(buffer, workbookEntry).toString('utf8')
    const pattern = /<sheet\b([^>]*)\/?>/g
    const match = pattern.exec(xml)
    if (match !== null) {
      name = /\bname="([^"]*)"/.exec(match[1])?.[1] ?? ''
      const rid = /\br:id="([^"]+)"/.exec(match[1])?.[1]
      target = rid ? rels.get(rid) ?? '' : ''
    }
  }
  if (target === '') target = 'worksheets/sheet1.xml'
  target = target.replace(/^\/?xl\//, '').replace(/^\.\//, '')
  const path = `xl/${target}`.replace(/\/\.\//g, '/')
  const entry = entries.get(path) ?? entries.get('xl/worksheets/sheet1.xml')
  if (entry === undefined) throw Object.assign(new Error('xlsx 里找不到工作表'), { code: 'invalid-xlsx' })
  const xml = readEntry(buffer, entry).toString('utf8')
  return { name: name || 'Sheet1', xml }
}

function readSheet(xml, shared) {
  const rows = []
  const rowPattern = /<row\b([^>]*)>([\s\S]*?)<\/row>/g
  let rowMatch
  let fallbackRow = 0
  while ((rowMatch = rowPattern.exec(xml)) !== null) {
    const rowIndex = Number(/\br="(\d+)"/.exec(rowMatch[1])?.[1] ?? fallbackRow + 1) - 1
    fallbackRow = rowIndex + 1
    const cellPattern = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g
    const row = []
    let cellMatch
    while ((cellMatch = cellPattern.exec(rowMatch[2])) !== null) {
      const attrs = cellMatch[1] ?? ''
      const body = cellMatch[2] ?? ''
      const reference = /\br="([A-Z]+)\d*"/.exec(attrs)?.[1]
      if (reference === undefined) continue
      const column = columnIndex(reference)
      const type = /\bt="([^"]+)"/.exec(attrs)?.[1] ?? ''
      let value
      if (type === 'inlineStr') {
        value = collectText(body)
      } else if (type === 's') {
        const index = Number(/<v>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? -1)
        value = shared[index] ?? ''
      } else if (type === 'b') {
        value = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1] === '1'
      } else if (type === 'str' || type === 'e') {
        value = collectText(body)
      } else {
        const raw = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1]
        if (raw === undefined) value = ''
        else {
          const number = Number(raw)
          value = Number.isFinite(number) ? number : unescapeXml(raw)
        }
      }
      row[column] = value
    }
    if (row.length > 0) rows[rowIndex] = row
    if (rows.length > MAX_ROWS) break
  }
  return rows.filter((row) => Array.isArray(row))
}

function collectText(body) {
  const texts = []
  const pattern = /<t\b[^>]*>([\s\S]*?)<\/t>/g
  let match
  while ((match = pattern.exec(body)) !== null) texts.push(unescapeXml(match[1]))
  return texts.join('')
}

function columnIndex(letters) {
  let value = 0
  for (const char of letters) value = value * 26 + (char.charCodeAt(0) - 64)
  return Math.max(0, value - 1)
}
