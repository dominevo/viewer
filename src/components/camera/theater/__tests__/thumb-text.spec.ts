import { describe, expect, it } from 'vitest'
import { notificationTextFields, thumbFallbackLayout } from '../thumb-text.js'

describe('notificationTextFields', () => {
  it('reads present fields, trimmed', () => {
    expect(
      notificationTextFields({
        notificationTitle: '  Person at door ',
        notificationSubtitle: 'Front',
        notificationBody: 'Alice arrived',
      }),
    ).toEqual({
      notificationTitle: 'Person at door',
      notificationSubtitle: 'Front',
      notificationBody: 'Alice arrived',
    })
  })
  it('omits absent, blank and non-string fields', () => {
    expect(notificationTextFields({})).toEqual({})
    expect(
      notificationTextFields({ notificationTitle: '   ', notificationSubtitle: 4, notificationBody: null }),
    ).toEqual({})
  })
})

describe('thumbFallbackLayout', () => {
  it('stays on the icon with no text', () => {
    expect(thumbFallbackLayout({}, 120)).toEqual({ mode: 'icon' })
  })
  it('shows title, subtitle and a 3-line body when tall enough', () => {
    expect(
      thumbFallbackLayout({ notificationTitle: 'T', notificationSubtitle: 'S', notificationBody: 'B' }, 64),
    ).toEqual({ mode: 'text', title: 'T', subtitle: 'S', body: 'B', bodyLines: 3 })
  })
  it('drops the body under 64 px', () => {
    expect(thumbFallbackLayout({ notificationTitle: 'T', notificationBody: 'B' }, 63)).toEqual({
      mode: 'text',
      title: 'T',
      subtitle: null,
      body: null,
      bodyLines: 0,
    })
  })
})

describe('hub row to ObjectEvent', () => {
  it('carries the notification text through toTrackSummary and trackToTimelineEvent', async () => {
    const { toTrackSummary } = await import('../../../../data/track-events.js')
    const { trackToTimelineEvent } = await import('../../../../data/use-device-tracks.js')
    const track = toTrackSummary(
      {
        trackId: 't1',
        deviceId: 1,
        className: 'person',
        firstSeen: 1,
        lastSeen: 2,
        notificationTitle: ' Door ',
        notificationBody: 'Someone',
      },
      'cam',
    )
    expect(track).not.toBeNull()
    if (track === null) return
    const event = trackToTimelineEvent(track)
    expect(event.notificationTitle).toBe('Door')
    expect(event.notificationBody).toBe('Someone')
    expect(event.notificationSubtitle).toBeUndefined()
  })
})
