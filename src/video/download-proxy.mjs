/**
 * 哔哩哔哩 / 抖音下载的代理选择。
 * 开关关闭时返回空字符串，调用方必须直连，不能沿用环境变量里的 HTTP 代理。
 * 开关开启时用插件「下载代理」；该项留空再用 HTTPS_PROXY / HTTP_PROXY。
 */
const PROXY_KEYS = ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'ALL_PROXY', 'all_proxy']

export function readProxyUrl(cfg, env = process.env) {
  const raw = String(cfg?.proxy || '').trim() || String(env.HTTPS_PROXY || env.https_proxy || env.HTTP_PROXY || env.http_proxy || '').trim()
  if (!raw || raw.startsWith('-')) return ''
  try {
    const u = new URL(raw)
    const ok = u.protocol === 'http:' || u.protocol === 'https:' || u.protocol === 'socks5:' || u.protocol === 'socks5h:' || u.protocol === 'socks4:'
    if (!ok || !u.hostname) return ''
    return raw
  } catch {
    return ''
  }
}

/** @param {'bilibili'|'douyin'} site */
export function videoDownloadProxy(cfg, site, env = process.env) {
  const on = site === 'douyin' ? cfg?.videoDouyinProxy === true : site === 'bilibili' ? cfg?.videoBilibiliProxy === true : false
  if (!on) return ''
  return readProxyUrl(cfg, env)
}

/** yt-dlp 子进程：--proxy 的值，以及去掉（或改写）代理环境变量后的环境。 */
export function ytdlpProxyPlan(cfg, env = process.env) {
  const url = videoDownloadProxy(cfg, 'bilibili', env)
  const child = { ...process.env }
  for (const key of PROXY_KEYS) delete child[key]
  if (url) {
    child.HTTP_PROXY = url
    child.HTTPS_PROXY = url
    child.http_proxy = url
    child.https_proxy = url
  }
  return { url, env: child }
}
