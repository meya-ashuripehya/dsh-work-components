import test from 'node:test'
import assert from 'node:assert/strict'
import { HarnessAgentGateway } from '../../vendor/wsz987/channel-harness/lib/agent-manager.js'

const SESSION = 'session-resume-preset-test'

function persistenceWith(headerPreset, selectedPreset) {
  return {
    async list() {
      return [{ header: { id: SESSION } }]
    },
    async open() {
      return {
        header: { id: SESSION, agentPreset: headerPreset },
        async read() {
          return {
            events: selectedPreset
              ? [{ type: 'agent-preset/selected', data: { agentPreset: selectedPreset } }]
              : [],
          }
        },
        async close() {},
      }
    },
  }
}

function gatewayFor({ persistedHeader, selectedPreset, routePreset }) {
  const mounted = []
  const resumed = []
  const persistence = persistenceWith(persistedHeader, selectedPreset)
  const ctx = {
    get(name) {
      if (name === 'agentPresets') {
        return {
          async resolve(id) { return { id } },
          async mount(_agentCtx, id) { mounted.push(id) },
        }
      }
      if (name === 'agentDefaultModel') return { currentSelection: () => undefined }
      return undefined
    },
    agents: {
      async resume(opts) {
        resumed.push(opts)
        const agent = { id: SESSION, ctx: { presetId: mounted.at(-1) } }
        await opts.setup?.(agent.ctx, agent)
        return { agent, dispose: async () => {} }
      },
    },
  }
  return {
    gateway: new HarnessAgentGateway(ctx, () => persistence),
    mounted,
    resumed,
    route: { preset: routePreset },
  }
}

test('resume keeps the session preset after a desktop switch, even when the channel route differs', async () => {
  const { gateway, mounted, resumed, route } = gatewayFor({
    persistedHeader: 'preset-original',
    selectedPreset: 'preset-selected',
    routePreset: 'preset-original',
  })
  const handle = await gateway.resume(SESSION, route)
  assert.equal(handle.id, SESSION)
  assert.equal(resumed.length, 1)
  assert.deepEqual(mounted, ['preset-selected'])
})

test('resume still uses the route preset when the persisted session has none', async () => {
  const { gateway, mounted, route } = gatewayFor({
    persistedHeader: undefined,
    selectedPreset: undefined,
    routePreset: 'preset-original',
  })
  await gateway.resume(SESSION, route)
  assert.deepEqual(mounted, ['preset-original'])
})

test('a persisted header preset wins over the channel route even without later selection events', async () => {
  const { gateway, mounted, route } = gatewayFor({
    persistedHeader: 'preset-original', selectedPreset: undefined, routePreset: 'preset-selected',
  })
  await gateway.resume(SESSION, route)
  assert.deepEqual(mounted, ['preset-original'])
})
