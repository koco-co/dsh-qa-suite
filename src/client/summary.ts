/**
 * 结果回流摘要组件（#120 / #121 共用）。
 *
 * 二次确认/批量导入/AI 生成结束后，用同一套「标题 + 指标 + 说明 + 操作」结构回流结果，
 * 避免每个入口各写一套提示语与排版。
 */
import type React from 'react'
import type { ClientKit } from './kit.js'

export interface SummaryMetric {
  label: string
  value: number | string
  hint?: string
  tone?: 'good' | 'warn' | 'bad' | 'muted'
}

export interface SummaryCardProps {
  title: string
  subtitle?: string | null
  metrics: SummaryMetric[]
  notes?: string[]
  tone?: 'good' | 'warn' | 'info'
  actions?: React.ReactNode
  onClose?: () => void
}

export function createSummarySection(kit: ClientKit) {
  const { h } = kit

  /** 摘要卡：指标行固定四列以内，窄屏自动换行。 */
  function SummaryCard(props: SummaryCardProps): JSX.Element {
    const { title, subtitle, metrics, notes, tone = 'info', actions, onClose } = props
    return h(
      'div',
      { className: `qa-summary qa-summary-${tone}`, role: 'status' },
      h(
        'div',
        { className: 'qa-summary-head' },
        h(
          'div',
          { className: 'qa-summary-heading' },
          h('div', { className: 'qa-summary-title' }, title),
          subtitle ? h('div', { className: 'qa-summary-sub' }, subtitle) : null,
        ),
        onClose ? h('button', { type: 'button', className: 'qa-btn qa-btn-sm', onClick: onClose }, '关闭') : null,
      ),
      metrics.length > 0
        ? h(
            'div',
            { className: 'qa-summary-metrics' },
            metrics.map((metric) =>
              h(
                'div',
                { key: metric.label, className: `qa-summary-metric${metric.tone ? ` qa-summary-metric-${metric.tone}` : ''}` },
                h('div', { className: 'qa-summary-metric-value' }, String(metric.value)),
                h('div', { className: 'qa-summary-metric-label' }, metric.label),
                metric.hint ? h('div', { className: 'qa-summary-metric-hint' }, metric.hint) : null,
              ),
            ),
          )
        : null,
      notes && notes.length > 0
        ? h(
            'ul',
            { className: 'qa-summary-notes' },
            notes.map((note, index) => h('li', { key: `${index}-${note}` }, note)),
          )
        : null,
      actions ? h('div', { className: 'qa-summary-actions' }, actions) : null,
    )
  }

  /** 历史条目：抽屉里逐条回看时复用同一套指标排版（更紧凑）。 */
  function SummaryRow(props: { title: string; meta?: string | null; metrics: SummaryMetric[]; extra?: React.ReactNode }): JSX.Element {
    const { title, meta, metrics, extra } = props
    return h(
      'div',
      { className: 'qa-summary-row' },
      h(
        'div',
        { className: 'qa-summary-row-head' },
        h('div', { className: 'qa-summary-row-title' }, title),
        meta ? h('div', { className: 'qa-hint' }, meta) : null,
      ),
      h(
        'div',
        { className: 'qa-summary-metrics qa-summary-metrics-compact' },
        metrics.map((metric) =>
          h(
            'div',
            { key: metric.label, className: 'qa-summary-metric' },
            h('div', { className: 'qa-summary-metric-value' }, String(metric.value)),
            h('div', { className: 'qa-summary-metric-label' }, metric.label),
          ),
        ),
      ),
      extra ?? null,
    )
  }

  return { SummaryCard, SummaryRow }
}
