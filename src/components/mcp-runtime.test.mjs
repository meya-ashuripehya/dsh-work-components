import test from 'node:test'
import assert from 'node:assert/strict'
import {createMcpRuntime, legacyStdioConfig, mcpConnectionIssue} from './mcp-runtime.mjs'

test('managed servers use host validation, readiness and confirmed teardown', async () => {
  const events=[]
  const handle={current:()=>({state:'connected',toolCount:1})}
  class Host {
    constructor(ctx){assert.equal(ctx,owner)}
    validate(config,path){events.push(['validate',config,path]);return {...config,resolved:true}}
    mount(config){assert.equal(config.resolved,true);events.push(['mount']);return {ready:Promise.resolve(handle),async dispose(){events.push(['dispose']);return {closeConfirmed:true}}}}
  }
  const owner={isolate(name){assert.equal(name,'mcpClientHost');return this},plugin(){throw Error('must use MCP host')}}
  const runtime=createMcpRuntime(owner,{McpClientHost:Host})
  const server=runtime.mount({serverName:'office',transport:'stdio',command:'python'})
  assert.equal(await server.ready,handle)
  assert.equal(events[0][1].startupTimeoutMs,30000)
  assert.deepEqual(events[0][2],['dsh-work-components','office'])
  await server.dispose()
  assert.deepEqual(events.map(e=>e[0]),['validate','mount','dispose'])
})

test('incomplete teardown is reported rather than silently replacing a server', async () => {
  for(const result of [{closeConfirmed:false},{closeConfirmed:true,cleanupError:'pipe still open'}]) {
    class Host {validate(c){return c} mount(){return {ready:Promise.resolve(null),dispose:async()=>result}}}
    await assert.rejects(createMcpRuntime({isolate(){return this}}, {McpClientHost:Host}).mount({serverName:'test'}).dispose())
  }
})

test('older hosts retain plugin lifecycle and activation errors', async () => {
  let disposed=false
  const server=createMcpRuntime({plugin(_plugin,config){assert.equal(config.startupTimeoutMs,30000);return {await:()=>Promise.reject(Error('activation failed')),dispose:async()=>{disposed=true}}}},{}).mount({serverName:'legacy'})
  await assert.rejects(server.ready,/activation failed/)
  await server.dispose();assert.equal(disposed,true)
})

test('reconnection, authorization and terminal failures expose the actual reason', () => {
  assert.equal(mcpConnectionIssue({state:'connected'}),null)
  assert.equal(mcpConnectionIssue({state:'connecting'}).state,'checking')
  for(const state of ['reconnecting','failed','waiting-credentials','waiting-authorization']) {
    assert.deepEqual(mcpConnectionIssue({state,lastError:'handshake failed'}),{state:'mcp-down',detail:'handshake failed',via:'mcp-client'})
  }
})

test('stdio gateway preserves server arguments, cwd and environment; HTTP is untouched',()=>{
  const input={transport:'stdio',serverName:'test',command:'python',args:['server.py','a b'],cwd:'C:/work',env:{PRIVATE_VALUE:'test-only'}}
  const output=legacyStdioConfig(input)
  assert.equal(output.command,process.execPath)
  assert.deepEqual(output.args.slice(1),['python','server.py','a b'])
  assert.equal(output.cwd,input.cwd)
  assert.equal(output.env.PRIVATE_VALUE,'test-only')
  assert.equal(input.command,'python')
  const http={transport:'streamable-http',url:'http://localhost/mcp'}
  assert.equal(legacyStdioConfig(http),http)
})
