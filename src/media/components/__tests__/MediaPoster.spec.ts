/**
 * @vitest-environment jsdom
 *
 * The play button over a cover resumes playback and is reachable by its label;
 * a poster without `onPlay` draws none.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent } from '@testing-library/react'
import React from 'react'

import { mountScreen } from '../../../testing/mount.js'
import { MediaPoster } from '../MediaPoster.js'

vi.mock('../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../testing/connection-stub.js')).connectionStubModule(),
)

afterEach(cleanup)

describe('MediaPoster play button', () => {
  it('calls onPlay from the labelled button', () => {
    const onPlay = vi.fn()
    const view = mountScreen(
      React.createElement(MediaPoster, { uri: null, headers: undefined, width: 100, height: 60, onPlay, playLabel: 'Resume Show' }),
    )
    fireEvent.click(view.getByLabelText('Resume Show'))
    expect(onPlay).toHaveBeenCalledTimes(1)
  })
  it('draws no button without onPlay', () => {
    const view = mountScreen(React.createElement(MediaPoster, { uri: null, headers: undefined, width: 100, height: 60 }))
    expect(view.queryByRole('button')).toBeNull()
  })
})
