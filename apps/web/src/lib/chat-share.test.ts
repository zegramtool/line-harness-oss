import { expect, test, vi } from 'vitest'
import { canShareSelection } from './chat-share'

const text = '架空の集合場所'
const files = [new File(['sample'], '写真02.png', { type: 'image/png' })]
const share = vi.fn()

test('requires each field and the complete combination to be supported', () => {
  const fields = { text, files }
  const canShare = vi.fn(() => true)
  expect(canShareSelection(fields, { share, canShare })).toBe(true)
  expect(canShare.mock.calls).toEqual([[{ text }], [{ files }], [fields]])
  expect(canShareSelection(fields, { share, canShare: data => !!data?.text })).toBe(false)
  expect(canShareSelection(fields, { share, canShare: data => !data?.text || !data.files })).toBe(false)
})

test('uses legacy text sharing only when the browser exposes share', () => {
  const legacy = { share } as unknown as Navigator
  expect(canShareSelection({ text }, legacy)).toBe(true)
  expect(canShareSelection({ files }, legacy)).toBe(false)
  expect(canShareSelection({ text }, {} as Navigator)).toBe(false)
})
