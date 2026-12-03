/**
 * 知识数据、设置、源码与经验沉淀视图。
 */
import type React from 'react'
import type { ClientKit } from '../../kit.js'
import type { DocItem, GitCommitItem, ExperienceItem } from './types.js'

export function createDataSection(kit: ClientKit) {
  const {
    React,
    h,
    useState,
    call,
    useLoad,
    qaConfirm,
    downloadFile,
    nowText,
    shortRepoPath,
    Badge,
    QaButton,
    QaQuickLinks,
    ErrorBanner,
    Empty,
    Field,
  } = kit

  function KnowledgeDataPage(): JSX.Element {
    const docs = useLoad<{ items: DocItem[] }>(() => call('/qa/api/docs'), [])
    const items = docs.data?.items ?? []
    return h(
      'div',
      { className: 'qa-stack' },
      h(ErrorBanner, { error: docs.error }),
      h(QaQuickLinks, {
        links: [
          { label: '去项目文档', moduleId: 'testsuite', pageId: 'docs' },
          { label: '看数据表统计', moduleId: 'testsuite', pageId: 'settings-data' },
        ],
      }),
      h(
        'div',
        { className: 'qa-panel' },
        h(
          'div',
          { className: 'qa-panel-head' },
          h('h3', null, `数据与知识库（${items.length}）`),
          h('span', { className: 'qa-hint' }, '需求文档索引；导入与编辑在「项目文档」页'),
        ),
        items.length === 0
          ? h(Empty, { text: '还没有文档：在「项目文档」粘贴 PRD 或 OpenAPI 文档。' })
          : h(
              'table',
              { className: 'qa-table' },
              h('thead', null, h('tr', null, h('th', null, '编号'), h('th', null, '标题'), h('th', null, '格式'), h('th', null, '状态'), h('th', null, '更新时间'))),
              h(
                'tbody',
                null,
                items.map((item) =>
                  h(
                    'tr',
                    { key: item.id },
                    h('td', { className: 'qa-mono' }, item.id),
                    h('td', null, item.title),
                    h('td', { className: 'qa-mono' }, item.format),
                    h('td', null, h(Badge, { status: item.status })),
                    h('td', { className: 'qa-hint' }, nowText(item.updatedAt)),
                  ),
                ),
              ),
            ),
      ),
    )
  }

  /* ---------- 项目设置与数据（v1.3）：备份 / 恢复 ---------- */

  interface BackupPayload {
    exportedAt: string
    formatVersion: number
    tables: Record<string, Record<string, Record<string, unknown>>>
  }

  function SettingsDataPage(): JSX.Element {
    const backup = useLoad<BackupPayload>(() => call('/qa/api/backup'), [])
    const audit = useLoad<{ items: Array<{ id: string; at: string; action: string; target: string; detail: string }> }>(() => call('/qa/api/audit?limit=20'), [])
    const [message, setMessage] = useState<string | null>(null)
    const [localError, setLocalError] = useState<string | null>(null)
    const [busy, setBusy] = useState(false)
    const [restoreText, setRestoreText] = useState('')
    const [confirmText, setConfirmText] = useState('')
    const tables = backup.data?.tables ?? {}
    const names = Object.keys(tables).sort()
    const total = names.reduce((sum, name) => sum + Object.keys(tables[name] ?? {}).length, 0)
    async function exportAssets(): Promise<void> {
      setBusy(true)
      setLocalError(null)
      try {
        const exported = (await call('/qa/api/assets/export?format=yaml')) as { filename: string; content: string; contentType: string }
        downloadFile(exported.filename, exported.content, exported.contentType || 'application/yaml; charset=utf-8')
        setMessage('已导出资产 YAML（含接口/用例/文档等，不含密钥）。')
      } catch (err) {
        setLocalError(err instanceof Error ? err.message : String(err))
      } finally {
        setBusy(false)
      }
    }
    function download(): void {
      if (!backup.data) return
      downloadFile(
        `dsh-qa-suite-backup-${new Date().toISOString().slice(0, 10)}.json`,
        JSON.stringify(backup.data, null, 2),
        'application/json',
      )
    }
    async function restore(): Promise<void> {
      setBusy(true)
      setLocalError(null)
      setMessage(null)
      try {
        const parsed = JSON.parse(restoreText) as unknown
        const data = await call('/qa/api/backup/restore', {
          method: 'POST',
          body: JSON.stringify({ backup: parsed, confirm: confirmText }),
        })
        const counts = Object.entries((data?.counts ?? {}) as Record<string, number>)
          .map(([key, value]) => `${key} ${value}`)
          .join('、')
        setMessage(`已恢复备份：${counts}`)
        setRestoreText('')
        setConfirmText('')
        backup.reload()
      } catch (err) {
        setLocalError(err instanceof Error ? err.message : String(err))
      } finally {
        setBusy(false)
      }
    }
    const disabled = busy || restoreText.trim() === '' || confirmText !== 'RESTORE'
    return h(
      'div',
      { className: 'qa-stack' },
      h(ErrorBanner, { error: backup.error ?? localError }),
      h(
        'div',
        { className: 'qa-panel' },
        h(
          'div',
          { className: 'qa-panel-head' },
          h('h3', null, `项目设置与数据（${names.length} 张表 / ${total} 条记录）`),
          h('span', { className: 'qa-hint' }, `备份生成时间 ${backup.data ? nowText(backup.data.exportedAt) : '—'}`),
        ),
        h(
          'div',
          { className: 'qa-row' },
          h('button', { type: 'button', className: 'qa-btn', onClick: download, disabled: !backup.data }, '导出备份 JSON'),
          h('button', { type: 'button', className: 'qa-btn', onClick: () => { void exportAssets() }, disabled: busy }, '导出资产 YAML'),
          h('button', { type: 'button', className: 'qa-btn qa-btn-ghost', onClick: () => backup.reload() }, '刷新统计'),
        ),
        names.length === 0
          ? h(Empty, { text: '还没有可备份的数据。' })
          : h(
              'table',
              { className: 'qa-table' },
              h('thead', null, h('tr', null, h('th', null, '数据表'), h('th', null, '记录数'))),
              h(
                'tbody',
                null,
                names.map((name) =>
                  h('tr', { key: name }, h('td', { className: 'qa-mono' }, name), h('td', null, String(Object.keys(tables[name] ?? {}).length))),
                ),
              ),
            ),
      ),
      h(
        'div',
        { className: 'qa-panel' },
        h(
          'div',
          { className: 'qa-panel-head' },
          h('h3', null, '恢复备份'),
          h('span', { className: 'qa-hint' }, '恢复会清空当前全部测试资产并写入备份内容，请先导出当前备份'),
        ),
        h(
          Field,
          { label: '备份 JSON' },
          h('textarea', {
            value: restoreText,
            onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => setRestoreText(event.target.value),
            placeholder: '粘贴「导出备份」得到的 JSON 内容…',
          }),
        ),
        h(
          'div',
          { className: 'qa-row' },
          h(
            Field,
            { label: '确认口令' },
            h('input', {
              className: 'qa-input',
              value: confirmText,
              onChange: (event: React.ChangeEvent<HTMLInputElement>) => setConfirmText(event.target.value),
              placeholder: '输入 RESTORE',
            }),
          ),
          h('button', { type: 'button', className: 'qa-btn qa-btn-danger', onClick: () => { void restore() }, disabled, title: busy ? undefined : restoreText.trim() === '' ? '请先粘贴导出的备份 JSON' : confirmText !== 'RESTORE' ? '请输入确认口令 RESTORE' : undefined }, busy ? '恢复中…' : '恢复备份'),
        ),
        message ? h('div', { className: 'qa-hint' }, message) : null,
      ),
      h(
        'div',
        { className: 'qa-panel' },
        h(
          'div',
          { className: 'qa-panel-head' },
          h('h3', null, '审计日志'),
          h('span', { className: 'qa-hint' }, '记录环境变量导入、密钥轮换等敏感操作（最近 20 条）'),
        ),
        audit.data?.items?.length
          ? h(
              'table',
              { className: 'qa-table' },
              h('thead', null, h('tr', null, h('th', null, '时间'), h('th', null, '操作'), h('th', null, '对象'), h('th', null, '说明'))),
              h(
                'tbody',
                null,
                audit.data.items.map((item) =>
                  h(
                    'tr',
                    { key: item.id },
                    h('td', { className: 'qa-hint' }, nowText(item.at)),
                    h('td', { className: 'qa-mono' }, item.action),
                    h('td', { className: 'qa-mono' }, item.target),
                    h('td', null, item.detail || '—'),
                  ),
                ),
              ),
            )
          : h(Empty, { text: '暂无审计记录：导入环境变量或轮换密钥后会出现在这里。' }),
      ),
    )
  }

  /* ---------- 数据库配置：SQLite / MySQL / PostgreSQL 只读客户端 ---------- */


  function SourcePage(): JSX.Element {
    const overview = useLoad<{ branch: string; repo: string; status: string[]; commits: GitCommitItem[] }>(() => call('/qa/api/source/overview'), [])
    const commits = overview.data?.commits ?? []
    return h(
      'div',
      { className: 'qa-stack' },
      h(ErrorBanner, { error: overview.error }),
      h(QaQuickLinks, {
        hint: '源码页只读：分析版本影响或从业务视角梳理模块请到「变更影响」「业务分析」。',
        links: [
          { label: '去变更影响', moduleId: 'testsuite', pageId: 'change-impact' },
          { label: '去业务分析', moduleId: 'testsuite', pageId: 'business-analysis' },
          { label: '去回归清单', moduleId: 'testsuite', pageId: 'regression' },
        ],
      }),
      h(
        'div',
        { className: 'qa-panel' },
        h('div', { className: 'qa-panel-head' }, h('h3', null, '源码与版本'), h('span', { className: 'qa-hint' }, '只读读取本插件仓库的 Git 信息（不解析外部被测仓库）')),
        overview.data
          ? h(
              'div',
              { className: 'qa-stack' },
              h('div', { className: 'qa-hint', title: overview.data.repo }, `仓库：${shortRepoPath(overview.data.repo)}`),
              h('div', { className: 'qa-hint' }, `分支：${overview.data.branch}`),
              h('div', { className: 'qa-hint' }, `工作区变更：${overview.data.status.length} 个文件`),
              overview.data.status.length > 0 ? h('pre', { className: 'qa-mono qa-doc-editor' }, overview.data.status.slice(0, 12).join('\n')) : null,
              h('h4', null, '最近提交'),
              h(
                'table',
                { className: 'qa-table' },
                h('thead', null, h('tr', null, h('th', null, '提交'), h('th', null, '日期'), h('th', null, '作者'), h('th', null, '说明'))),
                h('tbody', null, commits.map((commit) => h('tr', { key: commit.hash }, h('td', { className: 'qa-mono' }, commit.hash), h('td', null, commit.date), h('td', null, commit.author), h('td', null, commit.subject)))),
              ),
            )
          : h('div', { className: 'qa-hint' }, '加载中…'),
      ),
      h('div', { className: 'qa-analysis-muted' }, '需要基于提交 diff 做变更影响分析？到「变更影响」页发起 AI 分析。'),
    )
  }

  /** 经验沉淀（EXP-###，项目知识库）。 */
  function ExperiencePage(): JSX.Element {
    const list = useLoad<{ items: ExperienceItem[] }>(() => call('/qa/api/experiences'), [])
    const [title, setTitle] = useState('')
    const [content, setContent] = useState('')
    const [tags, setTags] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const submit = async (event: React.FormEvent): Promise<void> => {
      event.preventDefault()
      setBusy(true)
      setError(null)
      try {
        await call('/qa/api/experiences', { method: 'POST', body: JSON.stringify({ title, content, tags: tags.split(/[,，\s]+/).filter(Boolean) }) })
        setTitle('')
        setContent('')
        setTags('')
        list.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setBusy(false)
      }
    }
    const remove = async (id: string): Promise<void> => {
      try {
        await call(`/qa/api/experiences/${id}`, { method: 'DELETE' })
        list.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      }
    }
    const items = list.data?.items ?? []
    return h(
      'div',
      { className: 'qa-stack' },
      h(ErrorBanner, { error: list.error ?? error }),
      h(
        'div',
        { className: 'qa-panel' },
        h('div', { className: 'qa-panel-head' }, h('h3', null, `经验沉淀（${items.length}）`), h('span', { className: 'qa-hint' }, '把可复用的测试经验沉淀成条目，供 AI 会话与团队回看')),
        h('div', { className: 'qa-analysis-muted' }, '填写标题与内容后点「保存经验」；标签用逗号分隔，便于 AI 会话与团队检索。'),
        h(
          'form',
          { className: 'qa-form', onSubmit: submit },
          h(Field, { label: '标题' }, h('input', { value: title, required: true, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setTitle(event.target.value) })),
          h(Field, { label: '标签（逗号分隔）' }, h('input', { value: tags, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setTags(event.target.value) })),
          h(Field, { label: '内容' }, h('textarea', { rows: 4, value: content, onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => setContent(event.target.value) })),
          h(
            'div',
            { className: 'qa-form-actions' },
            h(QaButton, { disabled: busy, onClick: () => { setTitle(''); setTags(''); setContent(''); setError(null) } }, '取消'),
            h(QaButton, { variant: 'primary', type: 'submit', disabled: busy }, busy ? '保存中…' : '保存经验'),
          ),
        ),
        items.length === 0
          ? h(Empty, { text: '还没有经验沉淀。' })
          : h(
              'div',
              { className: 'qa-stack' },
              items.map((item) =>
                h(
                  'div',
                  { key: item.id, className: 'qa-panel' },
                  h('div', { className: 'qa-row', style: { justifyContent: 'space-between' } }, h('strong', null, `${item.id} ${item.title}`), h('button', { className: 'qa-btn qa-btn-danger qa-btn-sm', onClick: () => { void qaConfirm('删除经验 ' + item.id + '？删除后不可恢复。', { title: '删除经验沉淀' }).then((ok) => { if (ok) void remove(item.id) }) } }, '删除')),
                  item.tags.length > 0 ? h('div', { className: 'qa-hint' }, item.tags.join(' · ')) : null,
                  item.content ? h('pre', { className: 'qa-doc-editor' }, item.content) : null,
                  h('div', { className: 'qa-hint' }, '更新于 ' + nowText(item.meta.updatedAt)),
                ),
              ),
            ),
      ),
    )
  }

  /** 需求覆盖（只读派生）：文档/规则/测试点/用例的覆盖口径。 */

  return { KnowledgeDataPage, SettingsDataPage, SourcePage, ExperiencePage }
}
