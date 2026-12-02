import type { ArchiveEntry } from '../../core/archiveCodec'
import { rowTime } from '../../core/workspace'
import { StatusPill } from '../../library'
import ResultPanel from '../ResultPanel'

/**
 * 归档凭证详情：严格按原件展示演算输入、演算结论与签发说明。
 * 数据来自归档库中保存的原始 JSON，不读取本机当前演算，互不混入。
 */
export default function CredentialDetail({ entry }: { entry: ArchiveEntry }) {
  const view = entry.view
  const parameters = Object.entries(view.parameters)
  return <article className="archive-detail" data-testid="archive-detail" data-archive-id={entry.id}>
    <header className="archive-detail-head">
      <div className="archive-detail-title">
        <h3 data-testid="credential-serial">{view.serial ? '凭证编号 ' + view.serial : '未标注编号的凭证'}</h3>
        <p>{view.workspace || '交接凭证'}<span className="archive-scenario">{view.scenario ? ' · 场景：' + view.scenario : ''}</span></p>
      </div>
      <StatusPill tone="good">已验凭证</StatusPill>
    </header>

    <dl className="archive-meta">
      <div><dt>签发时间</dt><dd data-testid="credential-issued-at">{view.issuedAt ? rowTime(view.issuedAt) : '原件未记录'}</dd></div>
      <div><dt>演算时间</dt><dd>{view.runAt ? rowTime(view.runAt) : '原件未记录'}</dd></div>
      <div><dt>归档时间</dt><dd>{rowTime(entry.firstArchivedAt)}</dd></div>
      <div><dt>来源文件</dt><dd>{entry.sources.length} 个文件名</dd></div>
    </dl>

    <section className="credential-block" aria-labelledby="credential-inputs-title">
      <h4 id="credential-inputs-title">演算输入</h4>
      {view.inputs.length
        ? <ol className="credential-inputs" data-testid="credential-inputs">{view.inputs.map((input, index) => <li key={index}>{input}</li>)}</ol>
        : <p className="credential-missing">原件未列出演算输入。</p>}
      {parameters.length > 0 && <div className="credential-params">
        <h5>演算参数（原件）</h5>
        <dl>{parameters.map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{String(value)}</dd></div>)}</dl>
      </div>}
    </section>

    <section className="credential-block" aria-labelledby="credential-conclusion-title">
      <h4 id="credential-conclusion-title">演算结论</h4>
      {view.fullResult
        ? <ResultPanel result={view.fullResult} />
        : <>
          <p className="credential-headline" data-testid="credential-headline">{view.headline || '（原件未给出结论标题）'}</p>
          {view.summary && <p className="credential-summary">{view.summary}</p>}
          {view.findings.length > 0 && <ul className="credential-findings" data-testid="credential-findings">
            {view.findings.map((finding, index) => <li key={finding.id || index}>
              <div><strong>{finding.title}</strong>{finding.detail && <p>{finding.detail}</p>}</div>
              {finding.value && <StatusPill tone={finding.tone}>{finding.value}</StatusPill>}
            </li>)}
          </ul>}
        </>}
    </section>

    <section className="credential-block" aria-labelledby="credential-note-title">
      <h4 id="credential-note-title">签发说明</h4>
      <blockquote className="credential-note" data-testid="credential-note">{view.note || '（原件无签发说明）'}</blockquote>
      {view.issuedAt && <small className="credential-note-at">签发于 {rowTime(view.issuedAt)}</small>}
    </section>

    <details className="credential-raw">
      <summary>查看归档原件 JSON</summary>
      <pre data-testid="credential-raw-json">{JSON.stringify(entry.document, null, 2)}</pre>
    </details>

    <section className="credential-block credential-sources-block" aria-labelledby="credential-sources-title">
      <h4 id="credential-sources-title">各来源文件名（内容相同，仅留这一份）</h4>
      <ul className="source-file-list" data-testid="credential-sources">
        {entry.sources.map(source => <li key={source.fileName + source.importedAt}>
          <code>{source.fileName}</code>
          <small>{rowTime(source.importedAt)} 登记</small>
        </li>)}
      </ul>
    </section>
  </article>
}
