import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('../../lib/client.js', import.meta.url), 'utf8')
const context = {}
vm.runInNewContext(source.slice(source.indexOf('function mmFanTransform('), source.indexOf('function mmFlattenCards(')), context)

test('multimodal fan reserves every rotated corner for narrow, wide and tall cards', () => {
  for (const count of [2, 3, 5, 20]) {
    for (const [width, height] of [[80, 320], [180, 900], [336, 400], [600, 160]]) {
      const inset = context.mmFanInsets(count, width, height)
      for (let depth = 0; depth <= Math.min(count - 1, 4); depth++) {
        const angle = depth * 0.75 * Math.PI / 180
        for (const [x, y] of [[0, 0], [width, 0], [0, height], [width, height]]) {
          const rx = inset.left + depth * 8 + x * Math.cos(angle) - y * Math.sin(angle)
          const ry = depth * 3 + x * Math.sin(angle) + y * Math.cos(angle)
          assert.ok(rx >= 0 && rx <= inset.left + width + inset.right, `horizontal overflow: ${count}, ${width}×${height}, ${depth}`)
          assert.ok(ry >= 0 && ry <= height + inset.bottom, `vertical overflow: ${count}, ${width}×${height}, ${depth}`)
        }
      }
    }
  }
})

test('multimodal fan caps rotation at three degrees even with many attachments', () => {
  assert.equal(context.mmFanTransform(0), 'none')
  assert.match(context.mmFanTransform(1), /rotate\(0.75deg\)/)
  assert.match(context.mmFanTransform(100), /rotate\(3deg\)/)
})
