import test from 'node:test'
import assert from 'node:assert/strict'
import {canMountPlugin,mountPlugin,pluginReady} from './cordis-compat.mjs'

test('new hosts use ctx.use with the original receiver and arguments',()=>{
  const result={dispose(){}}
  const ctx={use(...args){assert.equal(this,ctx);assert.deepEqual(args,['plugin',{enabled:true}]);return result},plugin(){throw Error('deprecated API used')}}
  assert.equal(canMountPlugin(ctx),true)
  assert.equal(mountPlugin(ctx,'plugin',{enabled:true}),result)
})
test('old hosts retain ctx.plugin and unsupported hosts fail explicitly',()=>{
  const ctx={plugin(value){assert.equal(this,ctx);return value}}
  assert.equal(mountPlugin(ctx,'legacy'),'legacy')
  assert.equal(canMountPlugin({}),false)
  assert.equal(canMountPlugin(null),false)
  assert.throws(()=>mountPlugin({},'test'),/宿主不支持/)
})
test('readiness waits for activation and propagates errors',async()=>{
  let ready=false
  await pluginReady({async await(){await new Promise(setImmediate);ready=true}})
  assert.equal(ready,true)
  await assert.rejects(pluginReady({await:()=>Promise.reject(Error('failed'))}),/failed/)
})

test('legacy Cordis may throw when probing an unknown service property',()=>{
  const ctx={get use(){throw Error('cannot get property use without inject')},plugin(){assert.equal(this,ctx);return 'legacy'}}
  assert.equal(canMountPlugin(ctx),true)
  assert.equal(mountPlugin(ctx),'legacy')
})
