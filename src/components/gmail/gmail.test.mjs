import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { messageText } from './mime.mjs'
import { listMessages, openTunnel, readMessage, readProxy, sendMessage } from './mail.mjs'
import { encodeSubject, normalizeAppPassword, parseAddressList } from './password.mjs'
import { bufferIo, explainImap } from './protocol.mjs'
import { createDispatch, handleMessage } from './rpc.mjs'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { component } from './index.mjs'
import { maskSecrets, SECRET_KEYS } from '../../../lib/index.mjs'

const PASSWORD = 'abcd efgh ijkl mnop'

test('app password keeps the 16 letters and drops spaces', () => {
  assert.equal(normalizeAppPassword('abcd efgh ijkl mnop'), 'abcdefghijklmnop')
  assert.equal(normalizeAppPassword('  abcd\n'), 'abcd')
})

test('subject and addresses reject header injection', () => {
  assert.equal(encodeSubject('你好'), '=?UTF-8?B?5L2g5aW9?=')
  assert.throws(() => encodeSubject('hi\nBcc: x@y.z'), /换行/)
  assert.deepEqual(parseAddressList('a@b.com, c@d.com', '收件人'), ['a@b.com', 'c@d.com'])
  assert.throws(() => parseAddressList('a@b.com\nBcc: x@y.z', '收件人'), /无法识别/)
})

test('mime prefers the plain part and decodes quoted-printable html', () => {
  const raw = [
    'Content-Type: multipart/alternative; boundary="b"',
    '',
    '--b',
    'Content-Type: text/plain; charset=UTF-8',
    '',
    'plain line',
    '--b',
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: quoted-printable',
    '',
    '<p>=E4=BD=A0=E5=A5=BD</p>',
    '--b--',
    '',
  ].join('\r\n')
  assert.equal(messageText(raw), 'plain line')
  const htmlOnly = [
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: quoted-printable',
    '',
    '<p>=E4=BD=A0=E5=A5=BD</p>',
  ].join('\r\n')
  assert.equal(messageText(htmlOnly), '你好')
})

function literal(prefix, body, suffix) {
  const bytes = Buffer.from(body, 'utf8')
  return Buffer.concat([
    Buffer.from(`${prefix}{${bytes.length}}\r\n`),
    bytes,
    Buffer.from(suffix),
  ])
}

test('list and read use inbox search without putting the password in the result', async () => {
  const header = 'From: Ann <ann@example.com>\r\nSubject: =?UTF-8?B?5L2g5aW9?=\r\n\r\n'
  const listIo = bufferIo(Buffer.concat([
    Buffer.from('* OK\r\na001 OK LOGIN\r\na002 OK SELECT\r\n* SEARCH 5 9\r\na003 OK SEARCH\r\n'),
    literal('* 1 FETCH (UID 9 FLAGS (\\Seen) BODY[HEADER.FIELDS (FROM TO CC SUBJECT DATE)] ', header, ')\r\n'),
    Buffer.from('a004 OK FETCH\r\na005 OK LOGOUT\r\n'),
  ]))
  const deps = {
    address: 'me@gmail.com',
    password: 'abcdefghijklmnop',
    connectImap: async () => listIo,
  }
  const rows = await listMessages(deps, { query: 'newer_than:2d', limit: 5 })
  assert.equal(rows.length, 1)
  assert.equal(rows[0].uid, 9)
  assert.equal(rows[0].subject, '你好')
  assert.equal(rows[0].seen, true)
  assert.match(listIo.writes.join(''), /X-GM-RAW "newer_than:2d"/)
  assert.equal(listIo.writes.join('').includes('abcdefghijklmnop'), true)

  const raw = 'From: Ann <ann@example.com>\r\nSubject: Hi\r\n\r\nhello body\r\n'
  const readIo = bufferIo(Buffer.concat([
    Buffer.from('* OK\r\na001 OK LOGIN\r\na002 OK SELECT\r\n'),
    literal('* 1 FETCH (UID 9 FLAGS () BODY[] ', raw, ')\r\n'),
    Buffer.from('a003 OK FETCH\r\na004 OK LOGOUT\r\n'),
  ]))
  const mail = await readMessage({ ...deps, connectImap: async () => readIo }, 9)
  assert.equal(mail.text, 'hello body')
  assert.equal(explainImap('a001 NO [AUTHENTICATIONFAILED] Invalid credentials'), 'Gmail 拒绝了这个密码。请使用 16 位应用专用密码，不能用 Gmail 登录密码。刚生成的密码等一两分钟再试。')
})

test('send writes a real message and the tool text does not echo the password', async () => {
  const smtp = [
    '220 ready',
    '250-smtp.gmail.com',
    '250 AUTH',
    '220 TLS',
    '250 AUTH',
    '334 user',
    '334 pass',
    '235 ok',
    '250 from',
    '250 rcpt',
    '250 cc',
    '354 go',
    '250 queued',
  ].join('\r\n') + '\r\n'
  const io = bufferIo(smtp)
  const deps = {
    address: 'me@gmail.com',
    password: 'abcdefghijklmnop',
    connectSmtp: async () => io,
  }
  const dispatch = createDispatch(deps)
  const out = await handleMessage({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: { name: 'send_message', arguments: { to: 'a@b.com', cc: 'c@d.com', subject: '你好', text: 'hello\n.secret' } },
  }, dispatch)
  assert.equal(out.result.isError, undefined)
  assert.match(out.result.content[0].text, /已发送给 a@b.com/)
  assert.equal(out.result.content[0].text.includes('abcdefghijklmnop'), false)
  const data = io.writes.join('')
  assert.match(data, /Subject: =\?UTF-8\?B\?/)
  assert.match(data, /\r\n\.\.secret\r\n/)
  assert.match(data, /RCPT TO:<c@d.com>/)
})

test('launch keeps the app password out of the failure text and out of argv', () => {
  const secret = 'abcd efgh ijkl mnop'
  const off = component.launch({ gmailEnabled: false, gmailAddress: 'a@gmail.com', gmailAppPassword: secret })
  assert.equal(off.ok, false)
  const plan = component.launch({ gmailEnabled: true, gmailAddress: 'a@gmail.com', gmailAppPassword: secret })
  const dumped = JSON.stringify(plan)
  if (!plan.ok) {
    assert.equal(dumped.includes('abcdefghijklmnop'), false)
    assert.equal(dumped.includes(secret), false)
  } else {
    assert.equal(plan.config.env.GMAIL_APP_PASSWORD, 'abcdefghijklmnop')
    assert.equal(plan.config.args.some((arg) => String(arg).includes('abcdefghijklmnop')), false)
  }
  const other = component.launch({ gmailEnabled: true, gmailAddress: 'other@gmail.com', gmailAppPassword: '' })
  assert.equal(other.ok, false)
  assert.match(other.reason, /请填写该地址的 16 位应用专用密码/)
  assert.equal(other.reason.includes(secret), false)
})

test('empty settings no longer reuse any locally saved mailbox: a clear note asks for credentials', () => {
  const plan = component.launch({ gmailEnabled: true, gmailAddress: '', gmailAppPassword: '' })
  assert.equal(plan.ok, false)
  assert.match(plan.reason, /^请填写 Gmail 地址和应用专用密码。/)
  assert.match(plan.reason, /已移除/)
  assert.match(component.note({ gmailEnabled: true }), /请填写 Gmail 地址和应用专用密码/)
  assert.equal(component.note({ gmailAddress: 'a@gmail.com', gmailAppPassword: PASSWORD }).includes('请填写'), false)
  const badAddress = component.launch({ gmailEnabled: true, gmailAddress: 'nope', gmailAppPassword: PASSWORD })
  assert.match(badAddress.reason, /请填写有效的 Gmail 地址/)
})

test('send rejects an empty body before opening a connection', async () => {
  let opened = false
  await assert.rejects(sendMessage({
    address: 'me@gmail.com',
    password: 'x',
    connectSmtp: async () => { opened = true },
  }, { to: 'a@b.com', subject: 's', text: '  ' }), /正文/)
  assert.equal(opened, false)
})

test('proxy URL accepts authenticated Decodo-style endpoints and keeps direct override', () => {
  const proxy = readProxy({ GMAIL_PROXY: 'http://sp10abcd:p%40ss%3Aword@isp.decodo.com:10001' })
  assert.equal(proxy.host, 'isp.decodo.com')
  assert.equal(proxy.port, 10001)
  assert.equal(proxy.secure, false)
  assert.equal(proxy.headers['Proxy-Authorization'], `Basic ${Buffer.from('sp10abcd:p@ss:word').toString('base64')}`)
  assert.deepEqual(readProxy({ GMAIL_PROXY: 'user:secret@proxy.example:3128' }), {
    host: 'proxy.example',
    port: 3128,
    secure: false,
    headers: { 'Proxy-Authorization': `Basic ${Buffer.from('user:secret').toString('base64')}` },
  })
  assert.equal(readProxy({ GMAIL_PROXY: 'direct', HTTPS_PROXY: 'http://127.0.0.1:7890' }), null)
  assert.throws(() => readProxy({ GMAIL_PROXY: 'socks5://user:pass@proxy.example:1080' }), /只支持 HTTP\/HTTPS/)
  assert.throws(() => readProxy({ GMAIL_PROXY: 'http://user:pass@proxy.example:notaport' }), /格式不对/)
})

test('Gmail 专用代理设置优先传给子进程，且该字段按 secret 掩码', () => {
  const proxy = 'http://sp10abcd:p%40ss@isp.decodo.com:10001'
  const plan = component.launch({ gmailEnabled: true, gmailAddress: 'a@gmail.com', gmailAppPassword: PASSWORD, gmailProxy: proxy })
  if (plan.ok) assert.equal(plan.config.env.GMAIL_PROXY, proxy)
  assert.equal(JSON.stringify(component.launch({ gmailEnabled: true, gmailAddress: '', gmailAppPassword: '' })).includes(proxy), false)
  const client = readFileSync(new URL('../../../lib/client.js', import.meta.url), 'utf8')
  assert.match(client, /key: "gmailProxy", label: "Gmail 专用代理（可选）", type: "password"/)
  assert.equal(SECRET_KEYS.includes('gmailProxy'), true)
  const masked = maskSecrets({ gmailProxy: proxy })
  assert.notEqual(masked.gmailProxy, proxy)
  assert.equal(JSON.stringify(masked).includes('sp10abcd'), false)
})

test('openTunnel sends Proxy-Authorization on CONNECT and never echoes the password', async () => {
  let seen = null
  let tunneled = null
  const server = http.createServer()
  server.on('connect', (req, client) => {
    seen = { url: req.url, auth: req.headers['proxy-authorization'] }
    tunneled = client
    client.write('HTTP/1.1 200 Connection Established\r\n\r\n')
    client.on('data', (chunk) => client.write(chunk))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const port = server.address().port
    const socket = await openTunnel('imap.gmail.com', 993, { GMAIL_PROXY: `http://user%40x:p%40ss@127.0.0.1:${port}` })
    assert.equal(seen.url, 'imap.gmail.com:993')
    assert.equal(seen.auth, `Basic ${Buffer.from('user@x:p@ss').toString('base64')}`)
    const echo = await new Promise((resolve, reject) => {
      socket.once('data', (chunk) => resolve(chunk.toString()))
      socket.once('error', reject)
      socket.write('ping')
    })
    assert.equal(echo, 'ping')
    socket.destroy()
    tunneled.destroy()

    const rejectedServer = http.createServer()
    rejectedServer.on('connect', (req, client) => {
      client.end('HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="decodo"\r\n\r\n')
    })
    await new Promise((resolve) => rejectedServer.listen(0, '127.0.0.1', resolve))
    try {
      await assert.rejects(openTunnel('imap.gmail.com', 993, { GMAIL_PROXY: `http://user:topsecret@127.0.0.1:${rejectedServer.address().port}` }), (error) => {
        assert.match(error.message, /HTTP 407/)
        assert.match(error.message, /需要代理用户名和密码/)
        assert.equal(error.message.includes('topsecret'), false)
        return true
      })
    } finally {
      await new Promise((resolve) => rejectedServer.close(resolve))
    }
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
})
