import { meta } from './workspace'
import {
  archiveEntryId,
  parseCredential,
  type ArchiveEntry,
  type ArchiveFileRow,
  type BatchSession,
} from './archiveCodec'

/**
 * 值班凭证归档台：
 * - entries：去重后的归档凭证库，持久化在 localStorage（与本机演算状态分离）；
 * - batch：当前批次的文件清单与逐文件结论，持久化在 localStorage；
 * - 选中文件的原文缓存在 IndexedDB，页面中断/刷新后恢复批次时无需重新选文件；
 * - 归档按内容键 upsert，重复处理（重试/再次选择同一批）不会产生重复条目或来源名。
 */

const ENTRIES_KEY = meta.slug + ':archive-entries:v1'
const BATCH_KEY = meta.slug + ':archive-batch:v1'
const DB_NAME = meta.slug + '-archive-db'
const STORE_TEXTS = 'file-texts'
const STEP_TICK_MS = 120

export type ArchiveDeskState = {
  entries: ArchiveEntry[]
  batch: BatchSession | null
  /** 正在处理的文件行 uid（瞬时状态，不持久化） */
  busyUid: string | null
  /** 中断请求已发出、等待当前文件收尾（瞬时状态） */
  pauseRequested: boolean
  storageError: string
}

type TextRecord = { uid: string; text: string }

function readJson<T>(key: string): T | undefined {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return undefined
    return JSON.parse(raw) as T
  } catch {
    return undefined
  }
}

function writeJson(key: string, value: unknown): string {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return ''
  } catch {
    return '浏览器存储写入失败，请检查存储空间；本次归档进度可能无法在刷新后保留。'
  }
}

function isValidEntry(value: unknown): value is ArchiveEntry {
  const entry = value as ArchiveEntry | undefined
  return !!entry && typeof entry.id === 'string' && typeof entry.contentKey === 'string'
    && !!entry.view && Array.isArray(entry.sources)
}

function loadEntries(): ArchiveEntry[] {
  const data = readJson<unknown>(ENTRIES_KEY)
  return Array.isArray(data) ? data.filter(isValidEntry) : []
}

function loadBatch(): BatchSession | null {
  const batch = readJson<BatchSession | null>(BATCH_KEY)
  if (!batch || !Array.isArray(batch.files)) return null
  // 刷新时循环已经不在运行：把残留的 running 视为中断暂停，等待用户恢复。
  if (batch.state === 'running') batch.state = 'paused'
  return batch
}

function openTextDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_TEXTS)) {
        request.result.createObjectStore(STORE_TEXTS, { keyPath: 'uid' })
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB 打开失败'))
  })
}

async function idbPutText(uid: string, text: string): Promise<void> {
  try {
    const db = await openTextDb()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_TEXTS, 'readwrite')
      tx.objectStore(STORE_TEXTS).put({ uid, text } satisfies TextRecord)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()
  } catch {
    // 内存缓存仍可支撑本次会话；刷新恢复时会提示重新选择。
  }
}

async function idbGetText(uid: string): Promise<string | undefined> {
  try {
    const db = await openTextDb()
    const record = await new Promise<TextRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_TEXTS, 'readonly')
      const request = tx.objectStore(STORE_TEXTS).get(uid)
      request.onsuccess = () => resolve(request.result as TextRecord | undefined)
      request.onerror = () => reject(request.error)
    })
    db.close()
    return record?.text
  } catch {
    return undefined
  }
}

async function idbDeleteTexts(uids: string[]): Promise<void> {
  try {
    const db = await openTextDb()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_TEXTS, 'readwrite')
      const store = tx.objectStore(STORE_TEXTS)
      for (const uid of uids) store.delete(uid)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()
  } catch {
    // 忽略清理失败
  }
}

function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return 'row-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10)
}

function tick(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

export function createArchiveDesk() {
  let state: ArchiveDeskState = {
    entries: loadEntries(),
    batch: loadBatch(),
    busyUid: null,
    pauseRequested: false,
    storageError: '',
  }
  const textCache = new Map<string, string>()
  const observers = new Set<() => void>()
  let loopRunning = false

  function emit() {
    for (const refresh of observers) refresh()
  }

  function persistEntries(entries: ArchiveEntry[]): string {
    const error = writeJson(ENTRIES_KEY, entries)
    return error
  }

  function persistBatch(batch: BatchSession | null): string {
    return writeJson(BATCH_KEY, batch)
  }

  function commit(patch: Partial<ArchiveDeskState>, options: { persistEntries?: boolean; persistBatch?: boolean } = {}) {
    const { persistEntries: saveEntries = false, persistBatch: saveBatch = true } = options
    let next: ArchiveDeskState = { ...state, ...patch }
    const errors: string[] = []
    if (saveEntries) {
      const error = persistEntries(next.entries)
      if (error) errors.push(error)
    }
    if (saveBatch) {
      const error = persistBatch(next.batch)
      if (error) errors.push(error)
    }
    if (errors.length) next = { ...next, storageError: errors[0] }
    else if (!Object.prototype.hasOwnProperty.call(patch, 'storageError')) next = { ...next, storageError: '' }
    state = next
    emit()
  }

  function updateBatch(mutate: (batch: BatchSession) => BatchSession) {
    if (!state.batch) return
    const next = mutate(structuredClone(state.batch))
    next.updatedAt = new Date().toISOString()
    commit({ batch: next })
  }

  function markRow(uidValue: string, patch: Partial<ArchiveFileRow>) {
    updateBatch(batch => ({
      ...batch,
      files: batch.files.map(row => row.uid === uidValue ? { ...row, ...patch, at: new Date().toISOString() } : row),
    }))
  }

  async function addFiles(files: File[]): Promise<string> {
    const incoming = files.filter(file => file.size >= 0)
    if (!incoming.length) return '没有可加入的文件。'
    const now = new Date().toISOString()
    const rows: ArchiveFileRow[] = []
    for (const file of incoming) {
      const rowUid = uid()
      rows.push({ uid: rowUid, fileName: file.name, size: file.size, status: 'waiting', message: '待归档' })
      try {
        const text = await file.text()
        textCache.set(rowUid, text)
        await idbPutText(rowUid, text)
      } catch {
        // 读取失败时不写缓存：处理阶段会按“内容不可读”拒收并提示重新选择。
      }
    }

    const existing = state.batch
    if (existing && existing.state !== 'done') {
      const appended: BatchSession = { ...existing, files: [...existing.files, ...rows], updatedAt: now }
      commit({ batch: appended, pauseRequested: false })
    } else {
      const batch: BatchSession = { id: uid(), createdAt: now, updatedAt: now, state: 'ready', files: rows }
      commit({ batch, pauseRequested: false })
    }
    return ''
  }

  function pause() {
    if (state.batch?.state !== 'running') return
    commit({ pauseRequested: true })
  }

  function start() {
    const batch = state.batch
    if (!batch || batch.state === 'running') return
    if (!batch.files.some(row => row.status === 'waiting')) {
      commit({ batch: { ...batch, state: 'done' }, pauseRequested: false })
      return
    }
    commit({ batch: { ...batch, state: 'running' }, pauseRequested: false, busyUid: null })
    void runLoop()
  }

  function clearBatch() {
    const uids = state.batch?.files.map(row => row.uid) ?? []
    for (const rowUid of uids) textCache.delete(rowUid)
    void idbDeleteTexts(uids)
    commit({ batch: null, busyUid: null, pauseRequested: false })
  }

  async function processRow(row: ArchiveFileRow, batchId: string) {
    let text = textCache.get(row.uid)
    if (text === undefined) text = await idbGetText(row.uid)
    if (text === undefined) {
      markRow(row.uid, {
        status: 'rejected',
        message: `「${row.fileName}」的文件内容已不可读，请重新选择该文件后加入批次。`,
      })
      return
    }

    const result = parseCredential(text, row.fileName)
    if (!result.ok) {
      markRow(row.uid, { status: 'rejected', message: result.reason })
      return
    }

    const now = new Date().toISOString()
    const existing = state.entries.find(entry => entry.contentKey === result.key)
    if (existing) {
      const alreadyHasSource = existing.sources.some(source => source.fileName === row.fileName)
      const sources = alreadyHasSource
        ? existing.sources
        : [...existing.sources, { fileName: row.fileName, batchId, importedAt: now }]
      const updated: ArchiveEntry = { ...existing, sources, lastUpdatedAt: now }
      commit({ entries: state.entries.map(entry => entry.id === existing.id ? updated : entry) }, { persistEntries: true })
      markRow(row.uid, {
        status: 'archived',
        archiveId: existing.id,
        merged: true,
        message: alreadyHasSource
          ? `内容与库内凭证相同，且来源文件名已登记，未重复入档（${existing.sources.length} 个来源文件名）。`
          : `内容与已归档凭证相同，只保留一份并补登来源文件名「${row.fileName}」。`,
      })
      return
    }

    const entry: ArchiveEntry = {
      id: archiveEntryId(result.key),
      contentKey: result.key,
      serial: result.view.serial,
      document: result.doc,
      view: result.view,
      sources: [{ fileName: row.fileName, batchId, importedAt: now }],
      firstArchivedAt: now,
      lastUpdatedAt: now,
    }
    commit({ entries: [entry, ...state.entries] }, { persistEntries: true })
    markRow(row.uid, {
      status: 'archived',
      archiveId: entry.id,
      merged: false,
      message: result.view.serial
        ? `已归档，凭证编号 ${result.view.serial}${result.view.serialExplicit ? '' : '（按原件标识）'}。`
        : '已归档（原件未标注凭证编号）。',
    })
  }

  async function runLoop() {
    if (loopRunning) return
    loopRunning = true
    try {
      while (true) {
        const batch = state.batch
        if (!batch) break
        const nextRow = batch.files.find(row => row.status === 'waiting')
        if (!nextRow) {
          if (batch.state !== 'done') commit({ batch: { ...batch, state: 'done' }, busyUid: null, pauseRequested: false })
          else commit({ busyUid: null })
          break
        }
        if (state.pauseRequested) {
          commit({ batch: { ...batch, state: 'paused' }, busyUid: null, pauseRequested: false })
          break
        }

        commit({ busyUid: nextRow.uid }, { persistBatch: false })
        // 让出事件循环并保留节奏，使「中断」在文件之间可靠生效。
        await tick(STEP_TICK_MS)
        await processRow(nextRow, batch.id)
        await tick(0)
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      commit({ storageError: '归档过程中出现异常：' + message, busyUid: null, pauseRequested: false })
      if (state.batch && state.batch.state === 'running') {
        commit({ batch: { ...state.batch, state: 'paused' } })
      }
    } finally {
      loopRunning = false
      commit({ busyUid: null }, { persistBatch: false })
    }
  }

  return {
    state: () => state,
    subscribe(refresh: () => void) {
      observers.add(refresh)
      return () => { observers.delete(refresh) }
    },
    addFiles,
    start,
    pause,
    clearBatch,
  }
}

export const archiveDesk = createArchiveDesk()

// 便于离线演练与自动化核查读取归档台状态（不影响界面行为）。
if (typeof globalThis !== 'undefined') {
  (globalThis as unknown as { __archiveDesk?: typeof archiveDesk }).__archiveDesk = archiveDesk
}
