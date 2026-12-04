/**
 * 运行记录页：接口调试、批量列表、汇总报告与 newman 导入。
 */
import type React from 'react'
import type { ClientKit } from '../kit.js'
import { RUN_STATUS_FILTERS, runStatusLabel } from '../workbench-config.js'
import type { ApiItem, EnvItem } from './api/types.js'
import type { RunRecord } from './run-types.js'

export function createRunsSection(kit: ClientKit) {
  const { React, h, useState, call, useLoad, useAutoRefresh, downloadFile, nowText, isRunActive, Badge, QaSelect, Field, ErrorBanner, Empty, RunCancelButton, QaTableFrame, QaPager, usePaged } = kit
  const RunDrawer = kit.RunDrawer
  type RunItem = RunRecord

  function RunsTab(): JSX.Element {
    const [statusFilter, setStatusFilter] = useState('')
    const list = useLoad<{ items: RunItem[] }>(
      () => call(`/qa/api/runs?limit=50${statusFilter ? `&status=${encodeURIComponent(statusFilter)}` : ''}`),
      [statusFilter],
    )
    const apis = useLoad<{ items: ApiItem[] }>(() => call('/qa/api/interfaces'), [])
    const envs = useLoad<{ items: EnvItem[] }>(() => call('/qa/api/environments'), [])
    const [interfaceId, setInterfaceId] = useState('')
    const [environmentId, setEnvironmentId] = useState('')
    const [assertText, setAssertText] = useState('')
    const [busy, setBusy] = useState(false)
    const [result, setResult] = useState<{ run: RunItem; result: any } | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [detailRunId, setDetailRunId] = useState<string | null>(null)
    /** 取消后的即时终态：不等下一次拉取就先把该行更新为已取消。 */
    const [runOverrides, setRunOverrides] = useState<Record<string, RunItem>>({})
    const [cancelError, setCancelError] = useState<string | null>(null)
    const [exportFormat, setExportFormat] = useState<'md' | 'json' | 'html'>('md')
    const [exportBusy, setExportBusy] = useState(false)
    const [exportError, setExportError] = useState<string | null>(null)
    const [newmanBusy, setNewmanBusy] = useState(false)
    const [newmanMessage, setNewmanMessage] = useState<string | null>(null)
    const newmanRef = React.useRef<HTMLInputElement | null>(null)
    /** 轻提示 5 秒后自动消失，避免筛选/切换 tab 后仍残留上一次导入反馈。 */
    React.useEffect(() => {
      if (!newmanMessage) return undefined
      const timer = window.setTimeout(() => setNewmanMessage(null), 5000)
      return () => window.clearTimeout(timer)
    }, [newmanMessage])
    const importNewman = async (file: File): Promise<void> => {
      setNewmanBusy(true)
      setNewmanMessage(null)
      try {
        const text = await file.text()
        const data = await call('/qa/api/newman/import', { method: 'POST', body: JSON.stringify({ fileName: file.name, content: text }) })
        setNewmanMessage(`已导入 ${data.imported} 条运行记录${data.skipped ? `，跳过 ${data.skipped} 条` : ''}`)
        list.reload()
      } catch (err) {
        setNewmanMessage(`导入失败：${err instanceof Error ? err.message : String(err)}`)
      } finally {
        setNewmanBusy(false)
        if (newmanRef.current) newmanRef.current.value = ''
      }
    }
    /** 近 7 天运行汇总报告：host 生成内容，client 直接下载。 */
    const exportSummary = async (): Promise<void> => {
      setExportBusy(true)
      setExportError(null)
      try {
        const data = await call(`/qa/api/reports/summary?days=7&format=${exportFormat}`)
        downloadFile(String(data.filename ?? `runs-summary.${exportFormat}`), String(data.content ?? ''), String(data.contentType ?? 'text/plain'))
      } catch (err) {
        setExportError(err instanceof Error ? err.message : String(err))
      } finally {
        setExportBusy(false)
      }
    }

    const execute = async (event: React.FormEvent): Promise<void> => {
      event.preventDefault()
      setBusy(true)
      setError(null)
      let assertions: unknown
      if (assertText.trim()) {
        try {
          assertions = JSON.parse(assertText)
        } catch {
          setError('断言覆盖不是合法 JSON')
          setBusy(false)
          return
        }
        if (!Array.isArray(assertions)) {
          setError('断言覆盖必须是 JSON 数组')
          setBusy(false)
          return
        }
      }
      try {
        const data = await call('/qa/api/execute', {
          method: 'POST',
          body: JSON.stringify({ interfaceId, environmentId: environmentId || null, assertions }),
        })
        setResult(data)
        list.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setBusy(false)
      }
    }

    const items = (list.data?.items ?? []).map((item) => runOverrides[item.id] ?? item)
    const pagedRuns = usePaged(items)
    /** 存在排队中/执行中的行时每 2s 自动刷新；全部结束后自动停止。 */
    useAutoRefresh(items.some((item) => isRunActive(item.status)), list.reload, 2000)
    const applyCanceled = (run: RunItem): void => {
      setCancelError(null)
      setRunOverrides((prev) => ({ ...prev, [run.id]: run }))
      list.reload()
    }
    return h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: 12 } },
      h(ErrorBanner, { error: list.error ?? cancelError ?? error }),
      h(
        'div',
        { className: 'qa-panel' },
        h('div', { className: 'qa-panel-head' }, h('h3', null, '接口调试'), h('span', { className: 'qa-hint' }, '仅允许回环地址；断言与变量提取取自接口定义')),
        h(
          'form',
          { className: 'qa-form', onSubmit: execute },
          h(
            'div',
            { className: 'qa-row' },
            h(Field, { label: '接口' }, h(QaSelect, { value: interfaceId, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setInterfaceId(e.target.value), required: true }, h('option', { value: '' }, '选择接口…'), (apis.data?.items ?? []).map((item) => h('option', { key: item.id, value: item.id }, `${item.id} ${item.method} ${item.path}`)))),
            h(Field, { label: '环境（可选）' }, h(QaSelect, { value: environmentId, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setEnvironmentId(e.target.value) }, h('option', { value: '' }, '不使用环境'), (envs.data?.items ?? []).map((item) => h('option', { key: item.id, value: item.id }, `${item.id} ${item.name}`)))),
            h('button', { type: 'submit', className: 'qa-btn qa-btn-primary', disabled: busy || !interfaceId, title: !interfaceId ? '先选择要执行的接口' : undefined }, busy ? '执行中…' : '执行'),
            h('span', { className: 'qa-hint', style: { alignSelf: 'flex-end', paddingBottom: 9 } }, interfaceId ? '执行会写入运行记录，可导出报告或做 AI 失败归因' : '第 1 步：先在上方选择接口；第 2 步：需要时选择环境；第 3 步：点执行'),
          ),
          h(Field, { label: '断言覆盖（JSON 数组，可选）' }, h('textarea', { value: assertText, onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => setAssertText(e.target.value), placeholder: '[{"type":"status","expected":200},{"type":"max_ms","expected":800}]' })),
          h('div', { className: 'qa-hint' }, '接口的 path 会拼到环境 baseUrl 后；变量以 {{name}} 形式替换。断言类型：status / jsonpath / contains / max_ms / schema。执行结果写入运行记录。'),
        ),
      ),
      result
        ? h(
            'div',
            { className: 'qa-panel' },
            h(
              'div',
              { className: 'qa-panel-head' },
              h('h3', null, `执行结果 ${result.run.id}`),
              h(Badge, { status: result.run.status }),
            ),
            h(
              'div',
              { style: { padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 8 } },
              h('div', { className: 'qa-hint' }, `${result.run.request.method} ${result.run.request.url} → ${result.run.response?.status ?? '—'}，${result.run.response?.ms ?? 0}ms`),
              result.run.error ? h('div', { className: 'qa-error' }, result.run.error) : null,
              result.run.assertions.length > 0
                ? h('ul', { style: { margin: 0, paddingLeft: 18 } }, result.run.assertions.map((item, index) => h('li', { key: index, className: item.ok ? 'qa-hint' : 'qa-error' }, `${item.type}: ${item.message}`)))
                : h('div', { className: 'qa-hint' }, '该接口暂无断言（接口编辑后补）。'),
              result.run.response ? h('pre', { className: 'qa-mono', style: { maxHeight: 220, overflow: 'auto', background: '#fafbfc', padding: 10, borderRadius: 8 } }, result.run.response.bodyPreview.slice(0, 4000)) : null,
            ),
          )
        : null,
      h(
        'div',
        { className: 'qa-panel' },
        h(
          'div',
          { className: 'qa-panel-head' },
          h('h3', null, `运行记录（${items.length}）`),
          h(
            'div',
            { className: 'qa-table-actions' },
            h('span', { className: 'qa-hint' }, '节点流 / Web 用例支持「后台执行」，完成后同样出现在此；未结束运行每 2 秒自动刷新，可取消。'),
            h(
              QaSelect,
              {
                className: 'qa-select',
                value: statusFilter,
                onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setStatusFilter(event.target.value),
                'aria-label': '按运行状态筛选',
              },
              RUN_STATUS_FILTERS.map((option) => h('option', { key: option.value, value: option.value }, option.label)),
            ),
            items.some((item) => isRunActive(item.status)) ? h('span', { className: 'qa-run-poll-note' }, '自动刷新中…') : null,
            h('button', { className: 'qa-btn', onClick: () => list.reload() }, '刷新'),
            h(
              QaSelect,
              {
                className: 'qa-select',
                value: exportFormat,
                onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setExportFormat(event.target.value as 'md' | 'json' | 'html'),
                'aria-label': '汇总报告格式',
              },
              h('option', { value: 'md' }, 'Markdown'),
              h('option', { value: 'json' }, 'JSON'),
              h('option', { value: 'html' }, 'HTML'),
            ),
            h('button', { className: 'qa-btn', disabled: exportBusy, onClick: exportSummary }, exportBusy ? '生成中…' : '导出汇总报告'),
            h('input', {
              ref: newmanRef,
              type: 'file',
              accept: '.json,application/json',
              style: { display: 'none' },
              onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
                const file = event.target.files?.[0]
                if (file) void importNewman(file)
              },
            }),
            h('button', { className: 'qa-btn', disabled: newmanBusy, onClick: () => newmanRef.current?.click() }, newmanBusy ? '导入中…' : '导入 newman 报告'),
          ),
        ),
        h(ErrorBanner, { error: exportError }),
        newmanMessage ? h('div', { className: 'qa-hint' }, newmanMessage) : null,
        items.length > 0
          ? h(
              React.Fragment,
              null,
              h(
              QaTableFrame,
              // 运行记录显式声明：窄屏下先收起「开始时间」，编号/接口/结果/状态码保持可见。
              {
                tableId: 'run-records',
                className: 'qa-table',
                columns: [
                  { label: '编号', width: '12%', compact: true },
                  { label: '接口', width: '27%' },
                  { label: '结果', width: '9%', compact: true, align: 'center' },
                  { label: '状态码', width: '8%', compact: true, align: 'center' },
                  { label: '耗时', width: '9%', compact: true, align: 'right' },
                  { label: '开始时间', width: '14%', optional: true, compact: true, align: 'right' },
                  { label: '操作', width: '21%', align: 'center' },
                ],
              },
              h(
                'tbody',
                null,
                pagedRuns.items.map((item: RunItem) =>
                  h(
                    'tr',
                    { key: item.id },
                    h('td', { className: 'qa-mono' }, item.id),
                    h('td', { className: 'qa-hint' }, item.interfaceId ?? item.request.url),
                    h('td', null, h(Badge, { status: item.status }), item.defectId ? h('button', { className: 'qa-defect-row-badge', title: '查看关联缺陷', onClick: () => setDetailRunId(item.id) }, item.defectId) : null),
                    h('td', { className: 'qa-mono' }, item.response?.status ?? '—'),
                    h('td', { className: 'qa-mono' }, item.response ? `${item.response.ms}ms` : '—'),
                    h('td', { className: 'qa-hint' }, nowText(item.startedAt)),
                    h(
                      'td',
                      null,
                      h(
                        'div',
                        { className: 'qa-table-actions' },
                        h('button', { className: 'qa-btn', onClick: () => setDetailRunId(item.id) }, '查看'),
                        isRunActive(item.status) ? h(RunCancelButton, { runId: item.id, onCanceled: applyCanceled, onError: setCancelError }) : null,
                      ),
                    ),
                  ),
                ),
              ),
              ),
              h(QaPager, { page: pagedRuns.page, total: items.length, onPage: pagedRuns.setPage }),
            )
          : h(Empty, { text: statusFilter ? `没有状态为「${runStatusLabel(statusFilter)}」的运行记录。` : '暂无运行记录：选择接口与环境执行一次。' }),
      ),
      detailRunId ? h(RunDrawer, { runId: detailRunId, onClose: () => setDetailRunId(null), onRunChange: () => list.reload() }) : null,
    )
  }

  return { RunsTab }
}
