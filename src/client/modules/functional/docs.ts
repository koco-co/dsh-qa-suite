/**
 * 项目文档视图。
 */
import type React from 'react'
import type { ClientKit } from '../../kit.js'
import type { DocItem } from './types.js'

const DOC_NORMALIZED_KEYS = [
  'background',
  'goal',
  'roles',
  'scope',
  'mainFlow',
  'rules',
  'exceptions',
  'acceptance',
  'openQuestions',
  'sources',
] as const
const DOC_NORMALIZED_LABELS: Record<(typeof DOC_NORMALIZED_KEYS)[number], string> = {
  background: '背景与问题',
  goal: '目标与范围',
  roles: '角色与场景',
  scope: '功能清单',
  mainFlow: '主流程',
  rules: '业务规则',
  exceptions: '异常与边界',
  acceptance: '验收标准',
  openQuestions: '开放问题',
  sources: '来源引用',
}
type DocSection = { text: string; refs: string[] }
const emptyDocSections = (): Record<string, DocSection> =>
  Object.fromEntries(DOC_NORMALIZED_KEYS.map((key) => [key, { text: '', refs: [] }])) as Record<string, DocSection>
const sectionsOf = (doc: DocItem): Record<string, DocSection> => {
  const base = emptyDocSections()
  const saved = doc.normalized ?? {}
  for (const key of DOC_NORMALIZED_KEYS) {
    const section = saved[key]
    if (section) base[key] = { text: section.text ?? '', refs: Array.isArray(section.refs) ? [...section.refs] : [] }
  }
  return base
}

export function createDocsSection(kit: ClientKit) {
  const {
    React,
    h,
    useState,
    call,
    useLoad,
    nowText,
    Badge,
    ErrorBanner,
    Drawer,
    Empty,
    Field,
    QaModal,
    qaConfirm,
    startTestModeAiTask,
  } = kit

  function DocsTab(): JSX.Element {
    const [search, setSearch] = useState('')
    const docs = useLoad<{ items: DocItem[] }>(() => call(`/qa/api/docs${search.trim() ? `?q=${encodeURIComponent(search.trim())}` : ''}`), [search])
    const [selected, setSelected] = useState<DocItem | null>(null)
    const [editTitle, setEditTitle] = useState('')
    const [editContent, setEditContent] = useState('')
    const [editIteration, setEditIteration] = useState(false)
    const [saveBusy, setSaveBusy] = useState(false)
    const [openForm, setOpenForm] = useState(false)
    const [formIteration, setFormIteration] = useState(false)
    const [title, setTitle] = useState('')
    const [content, setContent] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [importBusy, setImportBusy] = useState(false)
    const [importMessage, setImportMessage] = useState<string | null>(null)
    const [pendingFile, setPendingFile] = useState<File | null>(null)
    const [pendingError, setPendingError] = useState<string | null>(null)
    const [pending, setPending] = useState<{ name: string; format: string; size: number; chars: number; openapi: boolean; docx: boolean } | null>(null)
    const fileRef = React.useRef<HTMLInputElement | null>(null)

    const [normDoc, setNormDoc] = useState<DocItem | null>(null)
    const [normSections, setNormSections] = useState<Record<string, DocSection>>(emptyDocSections())
    const [normBusy, setNormBusy] = useState(false)
    const [normNotice, setNormNotice] = useState<string | null>(null)
    const [normImportOpen, setNormImportOpen] = useState(false)
    const [normImportText, setNormImportText] = useState('')
    const [normImportError, setNormImportError] = useState<string | null>(null)

    const openNormalize = (doc: DocItem): void => {
      setNormDoc(doc)
      setNormSections(sectionsOf(doc))
      setNormNotice(null)
      setError(null)
    }

    const updateSection = (key: string, patch: Partial<DocSection>): void => {
      setNormSections((prev) => ({ ...prev, [key]: { ...prev[key], ...patch } }))
    }

    const saveNormalize = async (silent = false): Promise<DocItem | null> => {
      if (!normDoc) return null
      setNormBusy(true)
      setError(null)
      try {
        const data = await call(`/qa/api/docs/${normDoc.id}/normalize`, {
          method: 'POST',
          body: JSON.stringify({ normalized: normSections }),
        })
        const item = data.item as DocItem
        setNormDoc(item)
        docs.reload()
        if (!silent) setNormNotice(`已保存规范化草稿：${item.id}`)
        return item
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
        return null
      } finally {
        setNormBusy(false)
      }
    }

    const confirmNormalize = async (): Promise<void> => {
      if (!normDoc) return
      const saved = await saveNormalize(true)
      if (!saved) return
      setNormBusy(true)
      try {
        const data = await call(`/qa/api/docs/${saved.id}/normalize/confirm`, { method: 'POST', body: '{}' })
        const item = data.item as DocItem
        setNormDoc(item)
        setNormNotice(`规范化已确认：${item.id}（v${item.version ?? 1}）`)
        docs.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setNormBusy(false)
      }
    }

    const openNormalizeSession = async (doc: DocItem): Promise<void> => {
      try {
        await startTestModeAiTask({
          title: `需求文档规范化：${doc.title}`,
          skill: 'qa-requirement-design',
          instruction:
            '请读取下方需求原文，按 10 个固定章节输出规范化草稿 JSON（background/goal/roles/scope/mainFlow/rules/exceptions/acceptance/openQuestions/sources），每个章节包含 text 与 refs（原文片段引用，必须逐字摘录）；只输出一个 JSON 代码块，不要直接写入正式资产，用户会在文档页「导入 AI 回复」后人工确认。',
          context: [
            `文档编号：${doc.id}`,
            `标题：${doc.title}`,
            `接入方式：${doc.sourceType ?? 'file'}｜来源文件：${(doc.sourceFiles ?? []).join('、') || '—'}`,
            '字段契约：background 背景与问题 / goal 目标与范围 / roles 角色与场景 / scope 功能清单 / mainFlow 主流程 / rules 业务规则 / exceptions 异常与边界 / acceptance 验收标准 / openQuestions 开放问题 / sources 来源引用',
            `需求原文（截断至 6000 字符）：\n${(doc.content ?? '').slice(0, 6000)}`,
          ].join('\n'),
        })
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      }
    }

    const openIterationSession = async (doc: DocItem): Promise<void> => {
      try {
        await startTestModeAiTask({
          title: `迭代需求梳理：${doc.title}`,
          skill: 'qa-requirement-design',
          instruction: [
            '这是一个「迭代需求」（仅有简要描述或截图），请按技能中的「迭代需求梳理协议」执行：',
            '1. 先用 qa_list_function_modules、qa_list_business_rules、qa_list_test_points、qa_list_documents 核查既有资产，必要时用 qa_get_source_overview 查看源码现状；',
            '2. 输出本次变更点、受影响功能模块、可能受影响的既有规则、建议核查的源码位置；',
            '3. 最多提出 5 个高价值问题，每个问题写清「为什么问 / 影响哪个模块 / 可选答案」，并调用 qa_create_clarifications 写入待澄清事项草稿（detail 里带全三项）；',
            '4. 在用户回答问题前，不要创建正式测试点或业务规则；不要编造需求中没有的信息。',
          ].join('\n'),
          context: [
            `文档编号：${doc.id}`,
            `标题：${doc.title}`,
            `接入方式：${doc.sourceType ?? 'file'}｜迭代需求：是`,
            doc.isIteration && doc.sourceDocId ? `来源文档：${doc.sourceDocId}` : '',
            `需求原文（截断至 6000 字符）：\n${(doc.content ?? '').slice(0, 6000)}`,
          ].filter(Boolean).join('\n'),
        })
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      }
    }

    const importNormalizeReply = (): void => {
      setNormImportError(null)
      try {
        const start = normImportText.indexOf('{')
        const end = normImportText.lastIndexOf('}')
        if (start < 0 || end <= start) throw new Error('未找到 JSON 对象，请粘贴 AI 返回的完整 JSON')
        const parsed = JSON.parse(normImportText.slice(start, end + 1)) as Record<string, unknown>
        const source = (parsed.normalized ?? parsed) as Record<string, unknown>
        const next = emptyDocSections()
        let filled = 0
        for (const key of DOC_NORMALIZED_KEYS) {
          const value = source[key]
          if (!value) continue
          if (typeof value === 'string') {
            next[key] = { text: value, refs: [] }
            filled += 1
            continue
          }
          if (typeof value === 'object') {
            const section = value as { text?: unknown; refs?: unknown }
            const text = typeof section.text === 'string' ? section.text : ''
            const refs = Array.isArray(section.refs) ? section.refs.filter((ref): ref is string => typeof ref === 'string') : []
            next[key] = { text, refs }
            if (text.trim()) filled += 1
          }
        }
        if (filled === 0) throw new Error('JSON 中没有可识别的章节内容')
        setNormSections(next)
        setNormImportOpen(false)
        setNormImportText('')
        setNormNotice(`已导入 ${filled} 个章节的规范化草稿，请校对后确认`)
      } catch (err) {
        setNormImportError(err instanceof Error ? err.message : String(err))
      }
    }

    const importFile = async (file: File): Promise<void> => {
      setImportBusy(true)
      setError(null)
      setPendingError(null)
      setImportMessage(null)
      try {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve(String(reader.result ?? ''))
          reader.onerror = () => reject(new Error('读取文件失败'))
          reader.readAsDataURL(file)
        })
        const base64 = dataUrl.includes(',') ? dataUrl.slice(dataUrl.indexOf(',') + 1) : dataUrl
        const data = await call('/qa/api/docs/import', {
          method: 'POST',
          body: JSON.stringify({ fileName: file.name, base64 }),
        })
        setImportMessage(`已导入 ${data.item.id}（${data.item.format}，${String(data.item.content ?? '').length} 字符）`)
        setPending(null)
        setPendingFile(null)
        docs.reload()
      } catch (err) {
        setPendingError(err instanceof Error ? err.message : String(err))
      } finally {
        setImportBusy(false)
        if (fileRef.current) fileRef.current.value = ''
      }
    }

    const pickFile = async (file: File): Promise<void> => {
      setImportMessage(null)
      setPendingError(null)
      const ext = file.name.includes('.') ? file.name.slice(file.name.lastIndexOf('.')).toLowerCase() : ''
      if (!['.md', '.markdown', '.txt', '.json', '.yaml', '.yml', '.docx'].includes(ext)) {
        setError(`不支持的文件格式${ext ? '：' + ext : ''}，仅支持 .md / .markdown / .txt / .json / .yaml / .yml / .docx`)
        return
      }
      if (file.size > 6 * 1024 * 1024) {
        setError(`文件过大（${(file.size / 1024 / 1024).toFixed(1)} MB），单个文档上限 6 MB`)
        return
      }
      let chars = 0
      let openapi = false
      if (ext !== '.docx') {
        try {
          const text = await file.text()
          chars = text.length
          openapi = /["']?openapi["']?\s*:/.test(text) || /["']?swagger["']?\s*:/.test(text)
        } catch {
          chars = 0
        }
      }
      setError(null)
      setPendingFile(file)
      setPending({
        name: file.name,
        format: ext.replace('.', ''),
        size: file.size,
        chars,
        openapi: openapi && (ext === '.json' || ext === '.yaml' || ext === '.yml'),
        docx: ext === '.docx',
      })
    }

    const removeDoc = async (doc: DocItem): Promise<void> => {
      const ok = await qaConfirm(`确定删除文档「${doc.title}」吗？删除后不可恢复；被测试点引用的文档需先解除引用。`, {
        title: '删除需求文档',
        confirmLabel: '确定删除',
        danger: true,
      })
      if (!ok) return
      try {
        await call(`/qa/api/docs/${doc.id}`, { method: 'DELETE' })
        if (selected?.id === doc.id) setSelected(null)
        docs.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      }
    }

    const submit = async (event: React.FormEvent): Promise<void> => {
      event.preventDefault()
      setBusy(true)
      setError(null)
      try {
        await call('/qa/api/docs', { method: 'POST', body: JSON.stringify({ title, content, format: 'md', isIteration: formIteration }) })
        setTitle('')
        setContent('')
        setFormIteration(false)
        setOpenForm(false)
        docs.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setBusy(false)
      }
    }

    const confirm = async (id: string): Promise<void> => {
      try {
        await call(`/qa/api/docs/${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'confirmed' }) })
        docs.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      }
    }

    const openDoc = (doc: DocItem): void => {
      setSelected(doc)
      setEditTitle(doc.title)
      setEditContent(doc.content ?? '')
      setEditIteration(doc.isIteration === true)
      setError(null)
    }

    const saveDoc = async (): Promise<void> => {
      if (!selected) return
      setSaveBusy(true)
      setError(null)
      try {
        const data = await call(`/qa/api/docs/${selected.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ title: editTitle.trim(), content: editContent, isIteration: editIteration }),
        })
        setSelected(data.item as DocItem)
        docs.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setSaveBusy(false)
      }
    }

    const items = docs.data?.items ?? []
    return h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: 12 } },
      h(ErrorBanner, { error: docs.error ?? error }),
      h(
        'div',
        { className: 'qa-panel' },
        h(
          'div',
          { className: 'qa-panel-head' },
          h('h3', null, `需求文档（${items.length}）`),
          h(
            'div',
            { className: 'qa-row' },
            h('input', {
              value: search,
              onChange: (event: React.ChangeEvent<HTMLInputElement>) => setSearch(event.target.value),
              placeholder: '搜索标题或正文…',
              'aria-label': '搜索需求文档',
              style: { width: 200 },
            }),
            h(
              'button',
              {
                className: 'qa-btn',
                disabled: importBusy,
                onClick: () => fileRef.current?.click(),
              },
              importBusy ? '导入中…' : '上传文档',
            ),
            h('input', {
              ref: fileRef,
              type: 'file',
              accept: '.md,.markdown,.txt,.json,.yaml,.yml,.docx',
              style: { display: 'none' },
              onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
                const file = event.target.files?.[0]
                if (file) void pickFile(file)
              },
            }),
            h('button', { className: `qa-btn${openForm ? '' : ' qa-btn-primary'}`, onClick: () => setOpenForm((v) => !v) }, openForm ? '收起' : '新建文档'),
          ),
        ),
        importMessage ? h('div', { className: 'qa-hint' }, importMessage) : null,
        h('div', { className: 'qa-hint' }, '需求文档保留原文与规范化章节（可追溯原文片段）；「功能需求」是拆解后的模块资产，两者不重复。未确认的规范化结果不会生成正式业务规则或测试点。'),
        items.length > 0
          ? h(
              'table',
              { className: 'qa-table' },
              h('thead', null, h('tr', null, h('th', null, '编号'), h('th', null, '标题'), h('th', null, '状态'), h('th', null, '规范化'), h('th', null, '版本'), h('th', null, '更新时间'), h('th', null, '操作'))),
              h(
                'tbody',
                null,
                items.map((doc) =>
                  h(
                    'tr',
                    { key: doc.id },
                    h('td', { className: 'qa-mono' }, doc.id),
                    h(
                      'td',
                      null,
                      doc.title,
                      doc.isIteration ? h('span', { className: 'qa-pill qa-pill-amber', style: { marginLeft: 6 } }, '迭代') : null,
                      h('div', { className: 'qa-hint' }, doc.content ? `${doc.content.length} 字符` : '空内容'),
                    ),
                    h('td', null, h(Badge, { status: doc.status })),
                    h(
                      'td',
                      null,
                      doc.normalizeStatus === 'confirmed'
                        ? h('span', { className: 'qa-pill qa-pill-green' }, '已确认')
                        : h('span', { className: 'qa-pill qa-pill-gray' }, '未规范化'),
                    ),
                    h('td', { className: 'qa-hint' }, (doc.version ?? 0) > 0 ? `v${doc.version}` : '—'),
                    h('td', { className: 'qa-hint' }, nowText(doc.updatedAt)),
                    h(
                      'td',
                      null,
                      h('div', { className: 'qa-row', style: { gap: 6 } },
                        h('button', { className: 'qa-btn', onClick: () => openDoc(doc) }, '查看/编辑'),
                        h('button', { className: 'qa-btn', onClick: () => openNormalize(doc) }, '规范化'),
                        doc.isIteration ? h('button', { className: 'qa-btn', onClick: () => { void openIterationSession(doc) } }, '迭代梳理') : null,
                        doc.status === 'draft' ? h('button', { className: 'qa-btn', onClick: () => confirm(doc.id) }, '确认') : null,
                        h('button', { className: 'qa-btn qa-btn-danger', onClick: () => { void removeDoc(doc) } }, '删除'),
                      ),
                    ),
                  ),
                ),
              ),
            )
          : h(Empty, { text: '还没有需求文档', hint: '粘贴或上传 PRD、接口说明文档，保存后即可用 AI 拆解业务规则与测试点。' }),
        openForm
          ? h(
              'form',
              { className: 'qa-form', onSubmit: submit },
              h(Field, { label: '标题' }, h('input', { value: title, onChange: (e: React.ChangeEvent<HTMLInputElement>) => setTitle(e.target.value), placeholder: '例如：MuSen 商城 PRD v1', required: true })),
              h(Field, { label: '内容（Markdown / 纯文本）' }, h('textarea', { value: content, onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => setContent(e.target.value), placeholder: '粘贴需求文档…' })),
              h('label', { className: 'qa-check' }, h('input', { type: 'checkbox', checked: formIteration, onChange: (e: React.ChangeEvent<HTMLInputElement>) => setFormIteration(e.target.checked) }), '标记为迭代需求（仅有简要描述或截图，由 AI 主动提问梳理变更点）'),
              h('div', { className: 'qa-form-actions' }, h('button', { type: 'button', className: 'qa-btn', onClick: () => setOpenForm(false) }, '取消'), h('button', { type: 'submit', className: 'qa-btn qa-btn-primary', disabled: busy }, busy ? '保存中…' : '保存草稿')),
            )
          : null,
      ),
      pending && pendingFile
        ? h(
            QaModal,
            {
              title: '导入需求文档',
              description: '确认后将作为需求文档保存，可用于 AI 拆解业务规则与测试点；接口定义请到「接口自动化 → 接口管理」导入。',
              onClose: () => {
                if (importBusy) return
                setPending(null)
                setPendingFile(null)
                setPendingError(null)
              },
              footer: h(
                'div',
                { className: 'qa-row', style: { justifyContent: 'flex-end' } },
                h('button', { type: 'button', className: 'qa-btn', disabled: importBusy, onClick: () => { setPending(null); setPendingFile(null); setPendingError(null) } }, '取消'),
                h('button', { type: 'button', className: 'qa-btn qa-btn-primary', disabled: importBusy, onClick: () => { if (pendingFile) void importFile(pendingFile) } }, importBusy ? '导入中…' : '确认导入'),
              ),
            },
            h('div', { className: 'qa-defect-fields' },
              h('dt', null, '文件名'), h('dd', null, pending.name),
              h('dt', null, '识别类型'), h('dd', null, pending.docx ? 'Word 文档（docx）' : pending.openapi ? `接口定义（${pending.format.toUpperCase()}，将按普通文档保存）` : pending.format.toUpperCase()),
              h('dt', null, '文件大小'), h('dd', null, `${(pending.size / 1024).toFixed(1)} KB`),
              h('dt', null, '预估字符'), h('dd', null, pending.docx ? '—（docx 由宿主解析）' : `${pending.chars} 字符`),
            ),
            pending.openapi ? h('p', { className: 'qa-hint' }, '检测到接口定义内容：文档会整篇保存为需求文档；若需要导入接口清单，请改用「接口自动化 → 接口管理 → 导入接口」。') : null,
            pendingError ? h('p', { className: 'qa-field-err' }, pendingError) : null,
          )
        : null,
      selected
        ? h(
            Drawer,
            {
              title: `文档 ${selected.id}`,
              subtitle: `${selected.format} · ${selected.content.length} 字符 · ${selected.status}`,
              wide: true,
              onClose: () => setSelected(null),
            },
            h(ErrorBanner, { error }),
            h(
              'div',
              { className: 'qa-doc-editor' },
              h(Field, { label: '标题' }, h('input', { value: editTitle, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setEditTitle(event.target.value) })),
              h(Field, { label: '正文（Markdown / 纯文本）' }, h('textarea', { value: editContent, onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => setEditContent(event.target.value) })),
              h('label', { className: 'qa-check' }, h('input', { type: 'checkbox', checked: editIteration, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setEditIteration(event.target.checked) }), '迭代需求（变更点梳理时由 AI 主动提问）'),
              h(
                'div',
                { className: 'qa-row' },
                h('button', { className: 'qa-btn qa-btn-primary', disabled: saveBusy || !editTitle.trim(), onClick: () => { void saveDoc() } }, saveBusy ? '保存中…' : '保存'),
                selected.status === 'draft'
                  ? h('button', { className: 'qa-btn', onClick: () => { void confirm(selected.id); setSelected(null) } }, '确认生效')
                  : h('span', { className: 'qa-hint' }, '已生效（修改会自动保存为已生效内容）'),
              ),
            ),
          )
        : null,
      normDoc
        ? h(
            Drawer,
            {
              title: `需求文档规范化 ${normDoc.id}`,
              subtitle: `${normDoc.title} · ${normDoc.normalizeStatus === 'confirmed' ? `已确认 v${normDoc.version ?? 1}` : '草稿'}`,
              wide: true,
              onClose: () => { if (!normBusy) setNormDoc(null) },
              footer: h(
                'div',
                { className: 'qa-row', style: { justifyContent: 'flex-end' } },
                h('button', { type: 'button', className: 'qa-btn', disabled: normBusy, onClick: () => setNormDoc(null) }, '取消'),
                h('button', { type: 'button', className: 'qa-btn', disabled: normBusy, onClick: () => { void saveNormalize() } }, normBusy ? '保存中…' : '保存草稿'),
                h('button', { type: 'button', className: 'qa-btn qa-btn-primary', disabled: normBusy, onClick: () => { void confirmNormalize() } }, '确认规范化'),
              ),
            },
            h(ErrorBanner, { error }),
            normNotice ? h('div', { className: 'qa-hint' }, normNotice) : null,
            h(
              'div',
              { className: 'qa-row', style: { alignItems: 'center' } },
              h('button', { type: 'button', className: 'qa-btn', onClick: () => { void openNormalizeSession(normDoc) } }, 'AI 整理（测试模式）'),
              h('button', { type: 'button', className: 'qa-btn', onClick: () => { setNormImportError(null); setNormImportOpen(true) } }, '导入 AI 回复'),
              h('span', { className: 'qa-hint' }, '原文与规范化结果同时保留；每个章节的引用须逐字摘自原文。'),
            ),
            ...DOC_NORMALIZED_KEYS.map((key) =>
              h(
                'div',
                { key, style: { display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 12 } },
                h(Field, { label: DOC_NORMALIZED_LABELS[key] }, h('textarea', { rows: 3, value: normSections[key]?.text ?? '', onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => updateSection(key, { text: event.target.value }) })),
                h('input', {
                  value: (normSections[key]?.refs ?? []).join(' | '),
                  placeholder: '原文片段引用（多条用 | 分隔，可留空）',
                  'aria-label': `${DOC_NORMALIZED_LABELS[key]}原文引用`,
                  onChange: (event: React.ChangeEvent<HTMLInputElement>) => updateSection(key, { refs: event.target.value.split('|').map((item) => item.trim()).filter(Boolean) }),
                }),
              ),
            ),
          )
        : null,
      normImportOpen
        ? h(
            QaModal,
            {
              title: '导入 AI 规范化回复',
              description: '将测试模式会话返回的 JSON 粘贴到下方；导入后仅生成可编辑草稿，需人工校对并确认。',
              onClose: () => { if (!normBusy) setNormImportOpen(false) },
              footer: h(
                'div',
                { className: 'qa-row', style: { justifyContent: 'flex-end' } },
                h('button', { type: 'button', className: 'qa-btn', onClick: () => setNormImportOpen(false) }, '取消'),
                h('button', { type: 'button', className: 'qa-btn qa-btn-primary', disabled: !normImportText.trim(), onClick: importNormalizeReply }, '导入草案'),
              ),
            },
            h(Field, { label: 'AI 返回的 JSON' }, h('textarea', { rows: 10, value: normImportText, onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => setNormImportText(event.target.value), placeholder: '粘贴包含 normalized 或 10 个章节字段的 JSON…' })),
            normImportError ? h('p', { className: 'qa-field-err' }, normImportError) : null,
          )
        : null,
    )
  }


  return { DocsTab }
}
