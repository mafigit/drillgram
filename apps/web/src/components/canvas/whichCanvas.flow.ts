import type { Component } from 'vue'
import { MiniMap } from '@xyflow/vue'
import '@xyflow/vue/style.css'
import FlowCanvas from './FlowCanvas.vue'
import InteractionLayer from './InteractionLayer.vue'
import TimingLayer from './TimingLayer.vue'
import type * as Which from './whichCanvas'

// In the place of whichCanvas.ts in a build with VITE_DISPLAY_CANVAS=0 (vite.config.ts): Vue Flow.
export const painted: typeof Which.painted = false
export const Canvas: Component = FlowCanvas
export const Minimap: Component = MiniMap
export const layers: typeof Which.layers = { Interaction: InteractionLayer, Timing: TimingLayer }
