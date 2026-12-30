// Official MCP client regression: old servers ignore server/discover, but still
// support initialize/tools/list/tools/call. No external software or model calls.
import assert from 'node:assert/strict'
import {resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createMcpRuntime} from '../src/components/mcp-runtime.mjs'
import {mountPlugin,pluginReady} from '../src/cordis-compat.mjs'
const index=process.argv.indexOf('--host-dir')
if(index<0||!process.argv[index+1])throw Error('Required: --host-dir <official isolated host>')
const host=resolve(process.argv[index+1],'node_modules/@deepseek-ai')
const load=name=>import(pathToFileURL(join(host,name,'lib/index.js')).href)
const {Context,Service}=await load('cordis')
const {ToolsService}=await load('dsh-tools')
const {NativeToolRegistry}=await load('dsh-tool-registry-native')
const mcp=await load('dsh-mcp-client')
class Prompt extends Service {constructor(ctx){super(ctx,'systemPrompt')}tools(){return ()=>{}}}
const ctx=new Context();new Prompt(ctx);new ToolsService(ctx)
const off=ctx.tools.setRoot(new NativeToolRegistry())
// Simulate the built-in MCP manager's existing host service.
if(mcp.McpClientHost)new mcp.McpClientHost(ctx)
const source=`import {createInterface} from 'node:readline';
createInterface({input:process.stdin}).on('line',line=>{
const m=JSON.parse(line);if(m.id===undefined||m.method==='server/discover')return;
const result=m.method==='initialize'?{protocolVersion:'2024-11-05',capabilities:{tools:{}},serverInfo:{name:'legacy-fixture',version:'1'}}:
m.method==='tools/list'?{tools:[{name:'ping',description:'ping',inputSchema:{type:'object',properties:{}}}]}:
m.method==='tools/call'?{content:[{type:'text',text:'pong'}]}:{};
process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:m.id,result})+'\\n');});`
let runtime,server
const owner=mountPlugin(ctx,{name:'managed-mcp-regression',apply(sub){runtime=createMcpRuntime(sub,mcp)}})
await pluginReady(owner)
try{
  const config={transport:'stdio',serverName:'legacy_regression',command:process.execPath,args:['--input-type=module','-e',source],reconnect:{enabled:false}}
  server=runtime.mount(config)
  const handle=await Promise.race([server.ready,new Promise((_,reject)=>{const timer=setTimeout(()=>reject(Error('Legacy handshake hung')),12000);timer.unref()})])
  if(handle)assert.equal(handle.current().state,'connected')
  const name='mcp__legacy_regression__ping'
  assert.ok(ctx.tools.getAll().some(t=>t.name===name))
  const result=await ctx.tools.get(name).execute({}, {signal:AbortSignal.timeout(3000)})
  assert.equal(result.content[0].text,'pong')
  await server.dispose();server=null
  assert.equal(ctx.tools.get(name),undefined)
  // The same namespace can be mounted immediately after confirmed disposal.
  server=runtime.mount(config);await server.ready
  assert.ok(ctx.tools.get(name))
  await server.dispose();server=null
  console.log('Official MCP client: legacy handshake, listing, call, cleanup and remount passed')
}finally{if(server)await server.dispose();await owner.dispose();off()}
