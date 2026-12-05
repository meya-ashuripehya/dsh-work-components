import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { guardMultipartImageFetch, installMultipartImageUploadGuard } from './multipart.mjs'

function form() {
  const body = new FormData()
  body.set('expires_after[anchor]', 'created_at')
  body.set('expires_after[seconds]', '3600')
  body.set('file', new File([Uint8Array.of(1, 2, 3, 4)], 'image.png', { type: 'image/png' }))
  return body
}

test('image multipart encoding retains file, fields, auth and signal', async () => {
  const signal = new AbortController().signal
  let sent
  const fetch = guardMultipartImageFetch(async (url, init) => { sent = { url, init }; return new Response('ok') })
  await fetch('https://api.example/anthropic/files', { method: 'POST', body: form(), headers: { authorization: 'test-secret' }, signal, redirect: 'error' })
  assert.ok(sent.init.body instanceof Uint8Array)
  assert.equal(sent.init.signal, signal)
  assert.equal(sent.init.redirect, 'error')
  assert.equal(sent.init.headers.get('authorization'), 'test-secret')
  const decoded = await new Response(sent.init.body, { headers: sent.init.headers }).formData()
  assert.equal(decoded.get('expires_after[seconds]'), '3600')
  assert.equal(decoded.get('expires_after[anchor]'), 'created_at')
  assert.equal(decoded.get('file').name, 'image.png')
  assert.deepEqual(new Uint8Array(await decoded.get('file').arrayBuffer()), Uint8Array.of(1, 2, 3, 4))
})

test('other requests pass through unchanged and pre-aborted uploads never start', async () => {
  let count = 0
  const fetch = guardMultipartImageFetch(async (_url, init) => { count++; return init })
  const json = { method: 'POST', body: '{}' }
  assert.equal(await fetch('https://api.example/files', json), json)
  const other = { method: 'POST', body: form() }
  assert.equal(await fetch('https://api.example/other', other), other)
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(fetch('https://api.example/files', { method: 'POST', body: form(), signal: controller.signal }), { name: 'AbortError' })
  assert.equal(count, 2)
})

test('guard installation is idempotent and restores the original fetch after disposal', () => {
  const original = globalThis.fetch
  const releaseA = installMultipartImageUploadGuard()
  const wrapped = globalThis.fetch
  const releaseB = installMultipartImageUploadGuard()
  assert.equal(globalThis.fetch, wrapped)
  releaseA()
  releaseA()
  assert.equal(globalThis.fetch, wrapped)
  releaseB()
  assert.equal(globalThis.fetch, original)
})

test('delayed concurrent uploads survive mid-encoding cancellation in a child process', () => {
  const hostNode = join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'Programs', 'DeepSeek Harness', 'resources', 'runtime', 'primary-runtime', 'dependencies', 'node', 'bin', 'node.exe')
  const executable = existsSync(hostNode) ? hostNode : process.execPath
  const guardUrl = new URL('./multipart.mjs', import.meta.url).href
  const child = spawnSync(executable, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import {createServer} from 'node:http';
    import {guardMultipartImageFetch} from ${JSON.stringify(guardUrl)};
    let requests=0;
    let received=0;
    const server=createServer(async(req,res)=>{for await(const chunk of req){};received++;res.end('ok')});
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const url='http://127.0.0.1:'+server.address().port+'/files';
    const nativeFetch=globalThis.fetch;
    const fetch=guardMultipartImageFetch(async (url,init)=>{requests++;assert.ok(init.body instanceof Uint8Array);const res=await nativeFetch(url,init);await res.text();return res});
    await Promise.all(Array.from({length:24},async(_,i)=>{
      const file=new File([new Uint8Array(4096)],'slow.png',{type:'image/png'});
      file.stream=()=>new ReadableStream({async start(c){await new Promise(r=>setTimeout(r,30));c.enqueue(new Uint8Array(4096));c.close()}});
      const body=new FormData();body.set('file',file);body.set('expires_after[seconds]','3600');
      const controller=new AbortController();
      const result=fetch(url,{method:'POST',body,signal:controller.signal});
      if(i%2===0)setTimeout(()=>controller.abort(),5);
      try{await result;assert.equal(i%2,1)}catch(error){assert.equal(i%2,0);assert.equal(error.name,'AbortError')}
    }));
    await new Promise(r=>setTimeout(r,100));
    assert.equal(requests,12);
    assert.equal(received,12);
    await new Promise(resolve=>server.close(resolve));
    console.log('survived 24 uploads, 12 cancellations, no unhandled stream error');
  `], { encoding: 'utf8', timeout: 10000, windowsHide: true })
  assert.equal(child.status, 0, child.stderr || child.stdout)
  assert.match(child.stdout, /survived 24 uploads/)
})
