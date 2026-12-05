// Not built yet: textLint.spec.ts says what it does.
export const MAX_STEP_WORDS = 120
export const MAX_QUOTED_WORDS = 6
export const COURSE_HOSTS: readonly string[] = ['c4model.com']

export interface LintOptions {
  anchors: ReadonlySet<string>
  hosts?: readonly string[]
}

export function lintCourseText(_name: string, _markdown: string, _options: LintOptions): string[] {
  return []
}
