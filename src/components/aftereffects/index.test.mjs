import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import component, { probe, meta } from './index.mjs'
import { OFF } from '../shared.mjs'
import { Config } from '../../../lib/index.mjs'
test('published AE settings parse with safe defaults and reject invalid transport',()=>{
 const cfg=Config({})
 assert.equal(cfg.aftereffectsEnabled,false)
 assert.equal(cfg.aftereffectsPackage,'ae-mcp-pro@1.0.0')
 assert.equal(cfg.aftereffectsTransport,'auto')
 assert.equal(cfg.aftereffectsToolTimeoutMs,180000)
 assert.throws(()=>Config({aftereffectsTransport:'invalid'}))
 assert.throws(()=>Config({aftereffectsToolTimeoutMs:1}))
})
test('AE is opt-in and verification is scoped to recorded evidence', () => {
 assert.equal(component.launch({}), OFF)
 assert.equal(component.launch({aftereffectsEnabled:false}), OFF)
 assert.equal(component.spec({}), 'ae-mcp-pro@1.0.0')
 assert.equal(meta.maturity, 'verified')
 const evidence=readFileSync(new URL('../../../docs/aftereffects.md',import.meta.url),'utf8')
 assert.match(evidence,/26\.0/); assert.match(evidence,/macOS.*未验证/)
})
test('AE repeated automatic checks never execute tools or scripts',async()=>{
 let calls=0
 const name='mcp__aftereffects__bridge_status'
 const tools={view:()=>({visible:new Map([[name,{name}]])}),get(){calls++;throw Error('probe must be passive')}}
 for(let i=0;i<20;i++)assert.equal((await probe({tools,procs:async()=>new Set(['afterfx'])})).state,'connected')
 assert.equal(calls,0)
 assert.equal((await probe({tools,procs:async()=>new Set()})).state,'no-app')
 assert.equal((await probe({tools:{view:()=>({visible:new Map()})},procs:async()=>new Set(['afterfx'])})).state,'mcp-down')
 assert.equal((await probe({tools:{},procs:async()=>new Set(['afterfx'])})).state,'checking')
})
