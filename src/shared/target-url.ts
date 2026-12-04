/**
 * 被测目标地址校验：测试环境 base_url 等“执行目标”字段需要在保存阶段给出中文、可定位的提示，
 * 避免把底层 URL 解析异常（英文 Invalid URL）直接透传到页面。
 *
 * 说明：协议与访问范围的安全校验在本文件后续扩展；当前仅校验可解析性。
 */

export interface TargetUrlCheck {
  ok: boolean
  /** 校验失败时的中文行内提示；ok 为 true 时为空字符串。 */
  message: string
}

/** 校验目标地址格式：空值与无法解析的地址返回中文提示。 */
export function checkTargetUrl(rawUrl: string): TargetUrlCheck {
  const value = (rawUrl ?? '').trim()
  if (!value) return { ok: false, message: '请填写请求基础地址 base_url' }
  try {
    new URL(value)
  } catch {
    return { ok: false, message: '请求基础地址格式不正确，请填写完整的 http(s) 地址' }
  }
  return { ok: true, message: '' }
}
