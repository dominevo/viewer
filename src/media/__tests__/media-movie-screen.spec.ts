/**
 * @vitest-environment jsdom
 *
 * MediaMovieScreen, mounted: the main button plays from the top or resumes at
 * the saved position and goes to the player; a movie the hub cannot open says so.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, waitFor } from '@testing-library/react'
import React from 'react'

import { mountScreen } from '../../testing/mount.js'
import { routerCalls } from '../../testing/native-stubs/expo-router.js'
import { MediaMovieScreen } from '../MediaMovieScreen.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

afterEach(cleanup)

const movie = {
  id: 'm1',
  kind: 'movie',
  title: 'Heat',
  year: 1995,
  addedAt: 1,
  durationMs: 10_200_000,
  playable: true,
  progress: null,
  overview: 'A crew and a cop.',
}

describe('MediaMovieScreen', () => {
  it('plays from the top and opens the player', async () => {
    const view = mountScreen(React.createElement(MediaMovieScreen, { movieId: 'm1' }), {
      hub: { 'mediaLibrary.getItem': movie, 'mediaLibrary.getProgress': null },
    })
    const play = await view.findByText('Play')
    expect(view.getByText('Heat')).toBeTruthy()
    fireEvent.click(play)
    expect(routerCalls().map((c) => c.target)).toContain('/media/play/m1')
  })

  it('offers to resume at the saved position', async () => {
    const progress = { itemId: 'm1', positionMs: 603_000, durationMs: 10_200_000, watched: false, updatedAt: 5 }
    const view = mountScreen(React.createElement(MediaMovieScreen, { movieId: 'm1' }), {
      hub: { 'mediaLibrary.getItem': { ...movie, progress }, 'mediaLibrary.getProgress': progress },
    })
    await view.findByText('Heat')
    await view.findByText('Resume at 10:00')
  })

  it('says it could not open a movie the hub does not know', async () => {
    const view = mountScreen(React.createElement(MediaMovieScreen, { movieId: 'gone' }), {
      hub: { 'mediaLibrary.getItem': null },
    })
    await waitFor(() => expect(view.getByText('Could not open this movie')).toBeTruthy())
  })
})
