/**
 * 项目文档视图。
 */
import type React from 'react'
import type { ClientKit } from '../../kit.js'
import type { DocItem } from './types.js'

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
  } = kit

  function DocsTab(): JSX.Element {
    const [search, setSearch] = useState('')
    const docs = useLoad<{ items: DocItem[] }>(() => call(`/qa/api/docs${search.trim() ? `?q=${encodeURIComponent(search.trim())}` : ''}`), [search])
    const [selected, setSelected] = useState<DocItem | null>(null)
    const [editTitle, setEditTitle] = useState('')
    const [editContent, setEditContent] = useState('')
    const [saveBusy, setSaveBusy] = useState(false)
    const [openForm, setOpenForm] = useState(false)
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
        await call('/qa/api/docs', { method: 'POST', body: JSON.stringify({ title, content, format: 'md' }) })
        setTitle('')
        setContent('')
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
      setError(null)
    }

    const saveDoc = async (): Promise<void> => {
      if (!selected) return
      setSaveBusy(true)
      setError(null)
      try {
        const data = await call(`/qa/api/docs/${selected.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ title: editTitle.trim(), content: editContent }),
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
        items.length > 0
          ? h(
              'table',
              { className: 'qa-table' },
              h('thead', null, h('tr', null, h('th', null, '编号'), h('th', null, '标题'), h('th', null, '状态'), h('th', null, '更新时间'), h('th', null, '操作'))),
              h(
                'tbody',
                null,
                items.map((doc) =>
                  h(
                    'tr',
                    { key: doc.id },
                    h('td', { className: 'qa-mono' }, doc.id),
                    h('td', null, doc.title, h('div', { className: 'qa-hint' }, doc.content ? `${doc.content.length} 字符` : '空内容')),
                    h('td', null, h(Badge, { status: doc.status })),
                    h('td', { className: 'qa-hint' }, nowText(doc.updatedAt)),
                    h(
                      'td',
                      null,
                      h('div', { className: 'qa-row', style: { gap: 6 } },
                        h('button', { className: 'qa-btn', onClick: () => openDoc(doc) }, '查看/编辑'),
                        doc.status === 'draft' ? h('button', { className: 'qa-btn', onClick: () => confirm(doc.id) }, '确认') : h('span', { className: 'qa-hint' }, '已生效'),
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
    )
  }


  return { DocsTab }
}
