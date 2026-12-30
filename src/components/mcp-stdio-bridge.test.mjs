import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {once} from 'node:events'
import {fileURLToPath} from 'node:url'

async function deadline(promise,ms=6000) {
  let timer
  try {return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('stdio bridge timed out')),ms)})])}
  finally{clearTimeout(timer)}
}

function fixture(t,source) {
  const child=spawn(process.execPath,[fileURLToPath(new URL('./mcp-stdio-bridge.mjs',import.meta.url)),process.execPath,'--input-type=module','-e',source],{windowsHide:true,stdio:['pipe','pipe','pipe']})
  const closed=once(child,'close')
  const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]()
  t.after(async()=>{child.stdin.end();try{await deadline(closed)}catch{child.kill();await deadline(closed)} })
  return {child,closed,send:message=>child.stdin.write(JSON.stringify(message)+'\n'),async read(){const next=await deadline(lines.next());assert.equal(next.done,false);return JSON.parse(next.value)}}
}

test('legacy gateway refuses modern discovery and forwards requests and cancellation unchanged',async t=>{
  const f=fixture(t,`import {createInterface} from 'node:readline';
    createInterface({input:process.stdin}).on('line',line=>{const m=JSON.parse(line);
      if(m.method==='server/discover')return;
      process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:m.id??'notification',result:m})+'\\n');});`)
  f.send({jsonrpc:'2.0',id:1,method:'server/discover'})
  assert.equal((await f.read()).error.code,-32601)
  for(const request of [{jsonrpc:'2.0',id:2,method:'initialize',params:{protocolVersion:'2024-11-05'}},{jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'ping',arguments:{text:'hello'}}},{jsonrpc:'2.0',method:'notifications/cancelled',params:{requestId:3}}]) {
    f.send(request);assert.deepEqual((await f.read()).result,request)
  }
  f.child.stdin.end();await deadline(f.closed)
})

test('closing the gateway reaps a server that ignores stdin and SIGTERM',async t=>{
  const f=fixture(t,`process.on('SIGTERM',()=>{});process.stdin.resume();
    process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:1,result:{pid:process.pid}})+'\\n');setInterval(()=>{},1000);`)
  f.send({jsonrpc:'2.0',id:1,method:'initialize'})
  const pid=(await f.read()).result.pid
  f.child.stdin.end();await deadline(f.closed)
  assert.throws(()=>process.kill(pid,0),/ESRCH/)
})
