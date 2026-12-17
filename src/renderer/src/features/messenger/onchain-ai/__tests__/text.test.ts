import { describe, expect, it } from 'vitest'
import { trimToBoundary } from '../text'

describe('trimToBoundary', () => {
  it('stops at the last sentence end', () => {
    expect(trimToBoundary(', there was a dog. He found a big box of squa')).toBe(', there was a dog.')
    expect(trimToBoundary(' He said, "Hi!" Then the ca')).toBe(' He said, "Hi!"')
  })
  it('falls back to the last whole word, and keeps complete text', () => {
    expect(trimToBoundary(' a big box of squa')).toBe(' a big box of')
    expect(trimToBoundary(' The end.')).toBe(' The end.')
  })
})
