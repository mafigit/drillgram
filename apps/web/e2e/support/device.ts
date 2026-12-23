import { test } from '@playwright/test'

/** What a project stands for, on whichever canvas: `tablet` and `canvas-tablet` are a tablet, and `webkit` is a desktop. */
export type Device = 'desktop' | 'tablet' | 'phone'

/** The device this run is on, for a journey whose steps differ by it. */
export const device = (): Device => (['tablet', 'phone'] as const).find((name) => test.info().project.name.endsWith(name)) ?? 'desktop'
