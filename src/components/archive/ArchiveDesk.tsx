import { useMemo, useRef, useState, type ChangeEvent, type DragEvent, type KeyboardEvent } from 'react'
import { archiveDesk, useArchiveDesk } from '../../archive-store'
import { countSourceFiles, filterEntries, serialCounts, type ArchiveEntry } from '../../core/archiveCodec'
import { rowTime } from '../../core/workspace'
import { Button, StatusPill } from '../../library'
import CredentialDetail from './CredentialDetail'

const STATUS_LABEL: Record<string, string> = {
  ready: '待开始',
  running: '归档中',
  paused: '已中断',
  done: '已归齐',
}

export default function ArchiveDesk() {
  const desk = useArchiveDesk()
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState('')
  const [dragOver, setDragOver] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const batch = desk.batch
  const rows = batch?.files ?? []
  const terminalRows = rows.filter(row => row.status !== 'waiting')
  const archivedRows = rows.filter(row => row.status === 'archived')
  const rejectedRows = rows.filter(row => row.status === 'rejected')
  const mergedRows = archivedRows.filter(row => row.merged)
  const complete = !!batch && rows.length > 0 && terminalRows.length === rows.length
  const progress = rows.length ? Math.round((terminalRows.length / rows.length) * 100) : 0

  const filtered = useMemo(() => filterEntries(desk.entries, query), [desk.entries, query])
  const serials = useMemo(() => serialCounts(desk.entries), [desk.entries])
  const sourceCount = useMemo(() => countSourceFiles(desk.entries), [desk.entries])
  const selected: ArchiveEntry | undefined = desk.entries.find(entry => entry.id === selectedId)
    ?? filtered[0]
    ?? desk.entries[0]

  async function handleFiles(files: File[]) {
    if (files.length) await archiveDesk.addFiles(files)
  }

  function handleInputChange(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? [])
    void handleFiles(files)
    event.target.value = ''
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragOver(false)
    void handleFiles(Array.from(event.dataTransfer.files ?? []))
  }

  function handleDropKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget) return
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      inputRef.current?.click()
    }
  }

  return <section className="archive-desk" data-testid="archive-desk" aria-label="值班凭证批量归档">
    <section className="panel archive-batch-panel">
      <div className="archive-panel-head">
        <div className="archive-panel-intro">
          <h2>值班凭证批量归档</h2>
          <p>离线收齐各值班电脑的交接凭证：一次多选加入，逐文件给出<strong>归档</strong>或<strong>拒收</strong>结论；夹着坏文件也能随时查询已验过的凭证。内容相同只留一份并登记全部来源文件名，同号但内容不同的各自保留；中断后可恢复，重试不重复入档。</p>
        </div>
        <div className="actions archive-controls">
          <StatusPill tone={batch?.state === 'done' ? 'good' : batch?.state === 'paused' ? 'warn' : 'neutral'}>
            <span data-testid="batch-status" data-state={batch?.state ?? 'empty'}>{batch ? STATUS_LABEL[batch.state] : '未选择批次'}</span>
          </StatusPill>
          {batch?.state === 'ready' && <Button primary dataTestId="archive-start" onClick={() => archiveDesk.start()}>开始归档</Button>}
          {batch?.state === 'running' && <Button dataTestId="archive-pause" aria-label="中断归档（暂停后可恢复）" disabled={desk.pauseRequested} onClick={() => archiveDesk.pause()}>
            {desk.pauseRequested ? '正在中断…' : '中断归档'}
          </Button>}
          {batch?.state === 'paused' && <Button primary dataTestId="archive-resume" onClick={() => archiveDesk.start()}>恢复归档（继续重试未完成）</Button>}
          {complete && <Button dataTestId="archive-clear" onClick={() => { archiveDesk.clearBatch(); setSelectedId('') }}>清空本批清单</Button>}
        </div>
      </div>

      <div
        className={'archive-drop' + (dragOver ? ' is-over' : '')}
        onDragEnter={event => { event.preventDefault(); setDragOver(true) }}
        onDragOver={event => event.preventDefault()}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
        onClick={() => inputRef.current?.click()}
        onKeyDown={handleDropKey}
        role="button"
        tabIndex={0}
        aria-label="选择或拖入交接凭证文件"
      >
        <strong>选择凭证文件（可多选）</strong>
        <span>也可以把各值班电脑导出的 JSON 凭证拖到此处；文件只在本机浏览器内处理，支持离线。</span>
        <input
          ref={inputRef}
          className="visually-hidden"
          type="file"
          multiple
          accept=".json,application/json"
          data-testid="archive-file-input"
          aria-label="选择交接凭证文件，可多选"
          onChange={handleInputChange}
        />
      </div>

      {batch && rows.length > 0 ? <>
        <div className="archive-progress-row">
          <div className="archive-progress-track" role="progressbar" aria-label="批次结论进度"
            aria-valuemin={0} aria-valuemax={rows.length} aria-valuenow={terminalRows.length}>
            <span className="archive-progress-fill" style={{ width: progress + '%' }} />
          </div>
          <span className="archive-progress-text" data-testid="archive-progress-text">
            {terminalRows.length}/{rows.length} 个文件已有结论 · 归档 {archivedRows.length} · 拒收 {rejectedRows.length}
          </span>
        </div>

        {complete
          ? <div className="archive-complete" role="status" data-testid="archive-complete">
              <strong>本批已归齐</strong>
              <span>{rows.length} 个文件均有归档或拒收结论：{archivedRows.length} 个归档
                {mergedRows.length > 0 ? `（其中 ${mergedRows.length} 个文件与库内凭证内容相同，已合并来源）` : ''}，{rejectedRows.length} 个拒收。
                归档凭证可在下方凭证库按来源文件名查询并查看原件。
              </span>
            </div>
          : batch.state === 'paused'
            ? <div className="archive-notice warn" role="status" data-testid="archive-paused-notice">
                归档已中断，文件清单和已得结论都已保留。点击「恢复归档（继续重试未完成）」即可恢复，无需重新选择文件；已归档的凭证按内容去重，重试不会重复入档。
              </div>
            : batch.state === 'running'
              ? <div className="archive-notice" role="status">正在逐份校验原件并归档，可随时中断。</div>
              : <div className="archive-notice" role="status">已加入 {rows.length} 个文件，点击「开始归档」逐份处理。坏文件会给出拒收原因，不影响其他文件。</div>}

        <ul className="batch-file-list" data-testid="archive-file-list" aria-label="本批文件结论">
          {rows.map(row => <li key={row.uid} className="batch-file-row" data-testid="archive-file-row" data-status={row.status}>
            <span className="batch-file-name" title={row.fileName}>
              <span className={'batch-file-icon ' + row.status} aria-hidden="true">{row.status === 'rejected' ? '✕' : row.status === 'archived' ? '✓' : '…'}</span>
              <code>{row.fileName}</code>
              <small>{(row.size / 1024).toFixed(1)} KB</small>
            </span>
            <span className="batch-file-conclusion">
              <StatusPill tone={row.status === 'rejected' ? 'warn' : row.status === 'archived' ? 'good' : 'neutral'}>
                {row.status === 'rejected' ? '拒收' : row.status === 'archived' ? '已归档' : desk.busyUid === row.uid ? '归档中' : '待归档'}
              </StatusPill>
              <span className="batch-file-message" data-testid="archive-file-message">{row.message}</span>
            </span>
          </li>)}
        </ul>
      </> : <div className="empty archive-empty-batch">尚未选择批次文件。选择各值班电脑交来的交接凭证后，即可离线批量归档；已归档凭证会保存在当前站点浏览器中。</div>}

      {desk.storageError && <p className="feedback" role="alert" data-testid="archive-storage-error">{desk.storageError}</p>}
    </section>

    <section className="panel archive-library-panel" data-testid="archive-library-panel">
      <div className="archive-library-head">
        <div>
          <h2>已验凭证库</h2>
          <p className="archive-library-count" data-testid="archive-library-count">
            {desk.entries.length} 份凭证（按内容去重）· {sourceCount} 个来源文件名可查
          </p>
        </div>
        <label className="field archive-search-field">
          <span>查询凭证</span>
          <input type="search" data-testid="archive-search" aria-label="搜索已归档凭证（来源文件名、编号、输入、结论、签发说明）"
            value={query} onChange={event => setQuery(event.target.value)}
            placeholder="来源文件名 / 凭证编号 / 输入 / 结论 / 签发说明" />
        </label>
      </div>

      <div className="archive-library-grid">
        <div className="archive-entry-list" data-testid="archive-entry-list" aria-label="已归档凭证列表">
          {filtered.length === 0
            ? <div className="empty">{query ? `没有匹配「${query}」的已归档凭证，可换来源文件名或编号试试。` : '归档后的已验凭证会列在这里，可按来源文件名检索。'}</div>
            : filtered.map(entry => {
                const sameSerial = !!entry.serial && (serials.get(entry.serial) ?? 0) > 1
                const active = selected?.id === entry.id
                return <button type="button" key={entry.id}
                  className={'archive-entry' + (active ? ' active' : '')}
                  data-testid="archive-entry"
                  data-archive-id={entry.id}
                  data-serial={entry.serial}
                  aria-pressed={active}
                  onClick={() => setSelectedId(entry.id)}>
                  <span className="archive-entry-top">
                    <strong className="archive-entry-serial">{entry.serial || '未编号凭证'}</strong>
                    <StatusPill tone="good">已验</StatusPill>
                    {sameSerial && <StatusPill tone="warn">同号不同内容 ×{serials.get(entry.serial)}</StatusPill>}
                  </span>
                  <span className="archive-entry-title">{entry.view.workspace || '交接凭证'}{entry.view.scenario ? ' · ' + entry.view.scenario : ''}</span>
                  <span className="archive-entry-files" data-testid="archive-entry-sources">
                    {entry.sources.map(source => <code key={source.fileName + source.importedAt} className="source-chip">{source.fileName}</code>)}
                  </span>
                  <span className="archive-entry-meta">
                    <small>{entry.view.inputs.length} 条演算输入 · {rowTime(entry.firstArchivedAt)} 归档</small>
                    <span className="archive-entry-headline">{entry.view.headline}</span>
                  </span>
                </button>
              })}
        </div>
        {selected
          ? <CredentialDetail entry={selected} />
          : <div className="empty archive-detail-empty">选择左侧凭证，照原件查看演算输入、结论和签发说明。</div>}
      </div>
    </section>
  </section>
}
