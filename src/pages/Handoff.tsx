import { useState } from 'react'
import { Link } from 'react-router-dom'
import { exportHandoff } from '../core/exports'
import { meta, rowTime } from '../core/workspace'
import { useWorkspace, workspace } from '../store'
import { Button, StatusPill } from '../library'
import ResultPanel from '../components/ResultPanel'
import SectionHead from '../components/SectionHead'
import ArchiveDesk from '../components/archive/ArchiveDesk'

export default function Handoff() {
  const { runs, role, handoffs } = useWorkspace()
  const [selected, setSelected] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const run = runs.find(row => row.id === selected) ?? runs[0]
  const signed = handoffs.find(handoff => handoff.runId === run?.id)
  return <main>
    <SectionHead title={meta.modules[3]} hint="离线批量归档各值班电脑交来的交接凭证；本机演算计划仍在此处签发与导出。" />
    <ArchiveDesk />
    <section className="local-handoff-section" aria-label="本机演算签发">
      <h2>本机演算签发</h2>
      <p className="local-handoff-intro">这里只处理当前浏览器里的演算与待签发说明。上方归档库保存的是各值班电脑交来的凭证原件，按原件显示演算输入、结论和签发说明；本机待签发的演算不会进入归档库，两边互不混入。</p>
      {run ? <div className="work-grid">
        <div className="result-stack">
          <section className="panel"><h2>演算历史</h2><div className="run-list">{runs.map(row => <button key={row.id}
            className="run-choice" aria-pressed={run.id === row.id} onClick={() => { setSelected(row.id); setNote(''); setError('') }}>
            <strong>{row.scenario}</strong><small>{rowTime(row.at)} · {row.inputs.length} 条输入</small>
          </button>)}</div></section>
          <section className="panel">
            <div className="actions"><h2>交接凭证</h2><StatusPill tone={signed ? 'good' : 'neutral'}>{signed ? '已签发' : '待签发'}</StatusPill></div>
            {signed ? <p className="signed-note">{signed.note}<br /><small>{rowTime(signed.at)}</small></p> :
              <label className="field"><span>交接说明</span><textarea rows={3} disabled={role !== 'reviewer'} value={note} onChange={event => setNote(event.target.value)} /></label>}
            <div className="actions action-row">
              {!signed && <Button primary disabled={role !== 'reviewer'} onClick={() => setError(workspace.sign(run.id, note))}>{meta.handoff}</Button>}
              <Button onClick={() => exportHandoff(run, signed)} disabled={!signed || role === 'reader'}>导出凭证</Button>
            </div>
            {error && <p className="feedback" role="alert">{error}</p>}
            {!signed && role !== 'reviewer' && <p>请切换到复核员签发。</p>}
          </section>
        </div>
        <ResultPanel result={run.result} />
      </div> : <section className="empty">暂无结果。<Link className="app-link" to="/workbench">前往{meta.modules[2]}</Link></section>}
    </section>
  </main>
}
