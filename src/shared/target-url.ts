/**
 * 被测目标地址校验：测试环境 base_url 等“执行目标”字段需要在保存阶段给出中文、可定位的提示，
 * 避免把底层 URL 解析异常（英文 Invalid URL）直接透传到页面，也避免非法地址流入环境列表。
 *
 * 安全范围与执行器保持一致：仅允许 http(s) 且宿主机为本机回环地址。
 */

/** 与执行器一致的回环主机集合（含 IPv6 写法）。 */
export const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])

export interface TargetUrlCheck {
  ok: boolean
  /** 校验失败时的中文行内提示；ok 为 true 时为空字符串。 */
  message: string
}

/** 校验目标地址：空值、无法解析、非 http(s) 协议与非回环主机均返回中文提示。 */
export function checkTargetUrl(rawUrl: string): TargetUrlCheck {
  const value = (rawUrl ?? '').trim()
  if (!value) return { ok: false, message: '请填写请求基础地址 base_url' }
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return { ok: false, message: '请求基础地址格式不正确，请填写完整的 http(s) 地址' }
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { ok: false, message: '请求基础地址仅支持 http/https 协议' }
  }
  if (!LOOPBACK_HOSTS.has(url.hostname)) {
    return { ok: false, message: '当前仅允许配置本机回环地址（如 http://127.0.0.1:4173），请调整请求基础地址' }
  }
  return { ok: true, message: '' }
}
