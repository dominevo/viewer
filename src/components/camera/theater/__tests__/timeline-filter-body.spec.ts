import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

/**
 * The Filters panel body is pluggable: the camera keeps the activity filter,
 * another surface hands its own body, and the shared panel frame stays.
 */
const read = (rel: string): string => readFileSync(join(process.cwd(), 'src', rel), 'utf8')

describe('the Filters panel body is a union, not a fixed binding', () => {
  const panel = read('components/camera/theater/TimelineBodyPanel.tsx')

  it('offers the activity body and a custom render', () => {
    expect(panel).toContain("{ readonly kind: 'activity'; readonly binding: TimelineFilterBinding }")
    expect(panel).toContain("{ readonly kind: 'custom'; readonly render: (onClose: () => void) => React.ReactNode }")
    expect(panel).toContain("if (filterBody.kind === 'custom') return <>{filterBody.render(onClose)}</>")
  })

  it('the camera adapter passes the activity variant, with today\'s panel', () => {
    const adapter = read('components/camera/theater/TheaterTimeline.tsx')
    expect(adapter).toMatch(/filterBody=\{\{\s*kind: 'activity',\s*binding: \{/)
    expect(panel).toContain('<TimelineFilterPanel')
  })
})
