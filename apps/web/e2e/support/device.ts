import { test } from '@playwright/test'

/** What a project stands for: `tablet` and `phone` are what they say, and every other one is a desktop. */
export type Device = 'desktop' | 'tablet' | 'phone'

/** The device this run is on, for a journey whose steps differ by it. */
export const device = (): Device => (['tablet', 'phone'] as const).find((name) => test.info().project.name === name) ?? 'desktop'
