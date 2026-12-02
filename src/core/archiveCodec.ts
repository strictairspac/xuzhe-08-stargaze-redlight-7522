import type { Result, Tone } from './types'

/**
 * 交接凭证批量归档的解析与归一化。
 *
 * 凭证来源是各值班电脑导出的交接凭证（本应用 `exportHandoff` 的产物：
 * `{ workspace, run: Snapshot, handoff: Handoff }`），也兼容演练时手工
 * 准备的常见 JSON 凭证形状。解析只做结构校验与原样提取，不重新演算，
 * 归档库中保存的始终是原件 JSON。
 */

export type CredentialFinding = {
  id: string
  title: string
  detail: string
  value: string
  tone: Tone
}

export type CredentialView = {
  /** 凭证编号（同号判定依据）；提取不到时回退到演算/签发 id */
  serial: string
  /** 编号是否来自显式编号字段（否则是 id 回退） */
  serialExplicit: boolean
  workspace: string
  runId: string
  scenario: string
  runAt: string
  issuedAt: string
  parameters: Record<string, unknown>
  /** 演算输入，照原件字符串展示 */
  inputs: string[]
  /** 演算结论（标题级） */
  headline: string
  summary: string
  findings: CredentialFinding[]
  /** 签发说明，照原件文本展示 */
  note: string
  /** 原件里是否带有可直接用 ResultPanel 渲染的完整演算结果 */
  fullResult: Result | null
}

export type ArchiveEntry = {
  /** 归档条目稳定 id（由内容键派生，仅用于界面 key / testid） */
  id: string
  /** 规范化后的完整内容键：内容相同即相同 */
  contentKey: string
  serial: string
  document: unknown
  view: CredentialView
  sources: ArchiveSource[]
  firstArchivedAt: string
  lastUpdatedAt: string
}

export type ArchiveSource = {
  fileName: string
  batchId: string
  importedAt: string
}

export type ArchiveFileStatus = 'waiting' | 'archived' | 'rejected'

export type ArchiveFileRow = {
  uid: string
  fileName: string
  size: number
  status: ArchiveFileStatus
  /** 该文件的最终结论说明（归档/拒收原因） */
  message: string
  archiveId?: string
  /** 归档时命中了既有同内容凭证（来源文件名被合并） */
  merged?: boolean
  at?: string
}

export type BatchState = 'ready' | 'running' | 'paused' | 'done'

export type BatchSession = {
  id: string
  createdAt: string
  updatedAt: string
  state: BatchState
  files: ArchiveFileRow[]
}

export type ParseSuccess = { ok: true; doc: Record<string, unknown>; text: string; key: string; view: CredentialView }
export type ParseFailure = { ok: false; reason: string }
export type ParseResult = ParseSuccess | ParseFailure

const NUMBER_KEYS = [
  'credentialNo', 'credentialNumber', 'certificateNo', 'certNo', 'voucherNo',
  'receiptNo', 'handoverNo', 'serialNo', 'serialNumber', 'serial',
  'number', 'no', 'code', 'docNo', 'bizNo',
  '凭证编号', '凭证号', '单据编号', '交接编号', '编号', '序号',
]

const INPUT_KEYS = ['inputs', '演算输入', '输入清单', '输入', 'entries', 'items', 'records', '记录']
const CONCLUSION_HEAD_KEYS = ['headline', 'title', 'conclusion', 'resultTitle', '结论', '演算结论', '结果']
const SUMMARY_KEYS = ['summary', 'detail', 'description', '摘要', '说明', '结论说明']
const NOTE_KEYS = ['note', 'issuanceNote', 'signNote', 'signedNote', 'remark', 'remarks', 'comment', '签发说明', '签发意见', '交接说明', '备注']
const RUN_KEYS = ['run', 'snapshot', 'calculation', 'calculationRun', 'runRecord', '演算', '推演', '演算记录']
const HANDOFF_KEYS = ['handoff', 'signing', 'issuance', 'signature', 'signoff', '签发', '签发记录', '交接']
const ROOT_WRAPPER_KEYS = ['credential', 'voucher', 'certificate', 'receipt', 'payload', 'data', '凭证', '交接凭证']

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

function firstString(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim()
    if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  }
  return ''
}

/** 深度排序键的规范化序列化：语义相同的 JSON 得到相同内容键 */
export function stableStringify(value: unknown): string {
  return JSON.stringify(normalize(value))
}

function normalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalize)
  const record = asRecord(value)
  if (record) {
    return Object.keys(record).sort().reduce<Record<string, unknown>>((acc, key) => {
      acc[key] = normalize(record[key])
      return acc
    }, {})
  }
  return value
}

/** 稳定的 32 位 FNV-1a 哈希，用于派生短条目 id（去重仍以完整内容键为准） */
export function shortHash(input: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(36)
}

export function archiveEntryId(contentKey: string): string {
  return 'arc_' + shortHash(contentKey) + '_' + contentKey.length.toString(36)
}

function pickNumber(records: Array<Record<string, unknown> | undefined>): { serial: string; explicit: boolean } {
  for (const record of records) {
    if (!record) continue
    for (const key of NUMBER_KEYS) {
      const value = record[key]
      if (typeof value === 'string' && value.trim()) return { serial: value.trim(), explicit: true }
      if (typeof value === 'number' && Number.isFinite(value)) return { serial: String(value), explicit: true }
    }
  }
  for (const record of records) {
    if (!record) continue
    for (const key of ['credential', 'meta', 'info', 'envelope']) {
      const nested = asRecord(record[key])
      if (nested) {
        const found = pickNumber([nested])
        if (found.serial) return found
      }
    }
  }
  return { serial: '', explicit: false }
}

function inputToText(item: unknown): string {
  if (typeof item === 'string') return item.trim()
  if (typeof item === 'number' && Number.isFinite(item)) return String(item)
  const record = asRecord(item)
  if (!record) return ''
  const name = firstString(record.name, record.label, record.title, record.名称, record.目标)
  const id = firstString(record.id, record.code, record.no, record.编号)
  return [name, id && name !== id ? id : ''].filter(Boolean).join(' · ') || JSON.stringify(normalize(record))
}

function extractInputs(run: Record<string, unknown>): string[] {
  for (const key of INPUT_KEYS) {
    const raw = run[key]
    if (Array.isArray(raw)) {
      return raw.map(inputToText).filter(Boolean)
    }
  }
  return []
}

function normalizeTone(value: unknown): Tone {
  return value === 'good' || value === 'warn' || value === 'neutral' ? value : 'neutral'
}

function extractFindings(run: Record<string, unknown>, result: Record<string, unknown> | undefined): CredentialFinding[] {
  const raw: unknown = result?.findings ?? run.findings ?? run.发现
  if (!Array.isArray(raw)) return []
  return raw.map((item): CredentialFinding => {
    const record = asRecord(item)
    if (!record) return { id: '', title: String(item), detail: '', value: '', tone: 'neutral' }
    return {
      id: firstString(record.id),
      title: firstString(record.title, record.name, record.标题),
      detail: firstString(record.detail, record.description, record.text, record.详情),
      value: firstString(record.value, record.score, record.分值),
      tone: normalizeTone(record.tone),
    }
  }).filter(finding => finding.title || finding.detail)
}

function resolveRoot(doc: Record<string, unknown>): Record<string, unknown> {
  for (const key of ROOT_WRAPPER_KEYS) {
    const nested = asRecord(doc[key])
    if (nested && (nested.run || nested.handoff || nested.result || nested.inputs || nested.note || nested.conclusion)) {
      return nested
    }
  }
  return doc
}

function resolveRun(root: Record<string, unknown>): Record<string, unknown> {
  for (const key of RUN_KEYS) {
    const run = asRecord(root[key])
    if (run) return run
  }
  // 简化形状：根对象本身就是演算（带输入/结论/结果）
  if (root.result || root.inputs || root.conclusion || root.findings) return root
  return root
}

function resolveHandoff(root: Record<string, unknown>): Record<string, unknown> | undefined {
  for (const key of HANDOFF_KEYS) {
    const value = root[key]
    const record = asRecord(value)
    if (record) return record
    // 键本身直接是签发说明字符串时，包装成 { note: value }
    if (typeof value === 'string' && value.trim() && (key === '签发' || key === '交接')) {
      return { note: value }
    }
  }
  return undefined
}

function extractNote(root: Record<string, unknown>, handoff: Record<string, unknown> | undefined): string {
  for (const key of NOTE_KEYS) {
    const value = handoff?.[key] ?? root[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return ''
}

function extractParameters(run: Record<string, unknown>): Record<string, unknown> {
  const parameters = asRecord(run.parameters) ?? asRecord(run.params) ?? asRecord(run.参数)
  return parameters ? { ...parameters } : {}
}

function isFullResult(value: unknown): value is Result {
  const result = asRecord(value)
  return !!result
    && typeof result.headline === 'string'
    && Array.isArray(result.metrics)
    && Array.isArray(result.findings)
    && !!asRecord(result.plot)
    && Array.isArray((asRecord(result.plot) as Record<string, unknown>).marks)
}

/**
 * 解析一个凭证文件文本。成功时返回原样文档、规范化展示视图与内容键；
 * 失败时返回面向值班员的中文拒收原因。
 */
export function parseCredential(rawText: string, fileName: string): ParseResult {
  const bom = String.fromCharCode(0xfeff)
  const text = rawText.replace(new RegExp('^' + bom), '').trim()
  if (!text) return { ok: false, reason: `「${fileName}」是空文件，没有凭证内容。` }

  let doc: unknown
  try {
    doc = JSON.parse(text)
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    return { ok: false, reason: `「${fileName}」不是合法 JSON，文件可能已损坏或被截断（${detail}）。` }
  }
  const top = asRecord(doc)
  if (!top || Array.isArray(doc)) {
    return { ok: false, reason: `「${fileName}」的顶层内容不是 JSON 对象，不能作为交接凭证归档。` }
  }

  const root = resolveRoot(top)
  const run = resolveRun(root)
  const handoff = resolveHandoff(root)
  const resultRecord = asRecord(run.result) ?? (asRecord(run.conclusion) && !Array.isArray(run.conclusion) ? asRecord(run.conclusion) : undefined)

  const inputs = extractInputs(run)
  if (!inputs.length) {
    return { ok: false, reason: `「${fileName}」缺少演算输入（run.inputs 或记录清单），无法照原件核对。` }
  }

  const headline = firstString(
    resultRecord?.headline, resultRecord?.title, resultRecord?.conclusion, resultRecord?.text,
    run.headline, run.title, run.conclusion, root.headline, root.conclusion, root.结论,
  )
  const findings = extractFindings(run, resultRecord)
  if (!headline && !findings.length) {
    return { ok: false, reason: `「${fileName}」缺少演算结论（run.result.headline / conclusion），不是已完成的凭证。` }
  }

  const note = extractNote(root, handoff)
  if (!note) {
    return { ok: false, reason: `「${fileName}」缺少签发说明（handoff.note），未签发的演算不能作为交接凭证归档。` }
  }

  const number = pickNumber([root, handoff, run, top])
  const serial = number.serial || firstString(run.id, run.runId, handoff?.runId, root.runId, top.runId)

  const view: CredentialView = {
    serial,
    serialExplicit: number.explicit,
    workspace: firstString(root.workspace, root.workspaceTitle, root.app, top.workspace, top.title, top.workspaceName),
    runId: firstString(run.id, run.runId, handoff?.runId, root.runId),
    scenario: firstString(run.scenario, run.scene, root.scenario, root.template),
    runAt: firstString(run.at, run.createdAt, run.time),
    issuedAt: firstString(handoff?.at, handoff?.signedAt, handoff?.issuedAt, root.issuedAt, root.signedAt, handoff?.time),
    parameters: extractParameters(run),
    inputs,
    headline,
    summary: firstString(resultRecord?.summary, resultRecord?.detail, run.summary, root.summary, root.summaryText),
    findings,
    note,
    fullResult: isFullResult(run.result) ? run.result as Result : null,
  }

  return { ok: true, doc: root, text, key: stableStringify(root), view }
}

/** 归档库查询：来源文件名、编号、输入、结论、说明等任意原件文本均可命中 */
export function filterEntries(entries: ArchiveEntry[], query: string): ArchiveEntry[] {
  const term = query.trim().toLocaleLowerCase()
  if (!term) return entries
  return entries.filter(entry => {
    const view = entry.view
    const haystack = [
      entry.serial,
      entry.id,
      ...entry.sources.map(source => source.fileName),
      view.workspace, view.runId, view.scenario, view.headline, view.summary, view.note,
      ...view.inputs,
      ...Object.entries(view.parameters).map(([key, value]) => key + ' ' + String(value)),
      ...view.findings.flatMap(finding => [finding.id, finding.title, finding.detail, finding.value]),
    ]
    return haystack.some(value => String(value ?? '').toLocaleLowerCase().includes(term))
  })
}

export function countSourceFiles(entries: ArchiveEntry[]): number {
  return entries.reduce((total, entry) => total + entry.sources.length, 0)
}

export function serialCounts(entries: ArchiveEntry[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const entry of entries) {
    if (!entry.serial) continue
    counts.set(entry.serial, (counts.get(entry.serial) ?? 0) + 1)
  }
  return counts
}
