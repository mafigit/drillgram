import { expect, it } from 'vitest'
import { LABEL_SELECTOR, LIT_LABEL_SELECTOR, otherNames } from '../things'

// What the bar over a selected card keeps clear of, on either canvas: far out a canvas that paints
// has the names of cards and the labels of lines elsewhere than the elements for them stand.
const page = (html: string) => new DOMParser().parseFromString(html, 'text/html').body
const idsOf = (found: Iterable<Element>) => [...found].map(({ id }) => id)

it('has the names of the other cards and the labels of lines as Vue Flow draws them', () => {
  const canvas = page(`<div class="vue-flow">
    <div class="vue-flow__node" id="a"><b data-card-name id="name-a"></b></div>
    <div class="vue-flow__node" id="b"><b data-card-name id="name-b"></b></div>
    <svg><g class="edge-label is-lit"><g class="vue-flow__edge-textwrapper" id="lit"></g></g><g class="edge-label"><g class="vue-flow__edge-textwrapper" id="label"></g></g></svg>
  </div>`)
  expect(idsOf(otherNames(canvas, canvas.querySelector('#a')!))).toEqual(['name-b'])
  expect(idsOf(canvas.querySelectorAll(LABEL_SELECTOR))).toEqual(['lit', 'label'])
  expect(idsOf(canvas.querySelectorAll(LIT_LABEL_SELECTOR))).toEqual(['lit'])
})

it('has them where they are painted on the canvas that paints a picture, and those brought out far out alone', () => {
  const canvas = page(`<div class="display-canvas is-far-labels">
    <svg class="canvas-painting">
      <g data-piece="line:l" data-of="line" class="is-flowing"><rect data-part="label" id="lit"></rect><text data-part="label"></text></g>
      <g data-piece="line:m" data-of="line"><rect data-part="label" id="label"></rect></g>
      <g data-piece="frameLine:n" data-of="frameLine"><rect data-part="label" id="to-frame"></rect></g>
      <g data-piece="card:a" data-of="card"><text data-part="title" id="name-a"></text></g>
      <g data-piece="card:b" data-of="card"><text data-part="title" id="name-b"></text><text data-part="title" id="name-b-2"></text></g>
      <g data-piece="group:g" data-of="group"><text data-part="title" id="name-g"></text></g>
    </svg>
    <svg><g class="canvas-line"><rect class="canvas-label-hit" id="near"></rect></g><g class="canvas-message"><rect class="canvas-label-hit" id="message"></rect></g></svg>
    <div class="canvas-card" data-for="card:a" id="a"><p data-card-name></p></div>
    <div class="canvas-card" data-for="card:b"><p data-card-name></p></div>
  </div>`)
  expect(idsOf(otherNames(canvas, canvas.querySelector('#a')!))).toEqual(['name-b', 'name-b-2'])
  expect(idsOf(canvas.querySelectorAll(LABEL_SELECTOR))).toEqual(['lit', 'label', 'to-frame', 'message'])
  expect(idsOf(canvas.querySelectorAll(LIT_LABEL_SELECTOR))).toEqual(['lit'])
  canvas.querySelector('.display-canvas')!.classList.remove('is-far-labels')
  expect(idsOf(canvas.querySelectorAll(LIT_LABEL_SELECTOR))).toEqual([])
})
