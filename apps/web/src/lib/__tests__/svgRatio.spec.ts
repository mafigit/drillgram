import { describe, expect, it } from 'vitest'
import { svgRatio } from '../svgRatio'

describe('how wide a picture is for its height', () => {
  it('is what the SVG says of its size, whatever its unit, else its viewBox', () => {
    expect(svgRatio('<svg viewBox="0 0 205.4 76.7" xmlns="x"><path d="M0 0"/></svg>')).toBe(2.678)
    expect(svgRatio('<svg width="800px" height="800px" viewBox="-78.5 0 256 413">')).toBe(1)
    expect(svgRatio('<?xml version="1.0"?>\n<svg width="95.1mm" height="32mm">')).toBe(2.972)
    expect(svgRatio("<svg viewBox='0,0,48,24'>")).toBe(2)
  })

  it('is the viewBox\'s where only one side is given, or shares of nothing known', () => {
    expect(svgRatio('<svg width="1em" viewBox="0 0 24 48">')).toBe(0.5)
    expect(svgRatio('<svg width="100%" height="100%" viewBox="0 0 30 20">')).toBe(1.5)
  })

  it('is 1 where a picture says nothing of use', () => {
    for (const svg of ['', '<svg>', '<svg viewBox="0 0 0 0">', '<svg viewBox="none">', '<svg width="0" height="0">']) expect(svgRatio(svg), svg).toBe(1)
  })
})
