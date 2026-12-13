import { describe, expect, it } from 'vitest'
import { saveWallGridAs } from '../wall-save-as-grid.js'
import { useGridStore } from '../../store/grid-store.js'

describe('saveWallGridAs', () => {
  it('copies the members into a new own grid and selects it as g:<id>', () => {
    useGridStore.setState({ grids: [], hydrated: true })
    const { createGrid, setGridCameras } = useGridStore.getState()
    const saved = saveWallGridAs({
      name: 'Motion',
      defaultName: 'Grid',
      serverId: 'srv',
      cameraIds: [4, 2, 9],
      createGrid,
      setGridCameras,
    })
    expect(saved.key).toBe(`g:${saved.id}`)
    const stored = useGridStore.getState().grids.find((g) => g.id === saved.id)
    expect(stored?.name).toBe('Motion')
    expect(stored?.serverId).toBe('srv')
    expect(stored?.cameraIds).toEqual([4, 2, 9])
  })

  it('a later change to the source set does not touch the saved grid', () => {
    useGridStore.setState({ grids: [], hydrated: true })
    const { createGrid, setGridCameras } = useGridStore.getState()
    const source = [1, 2]
    const saved = saveWallGridAs({ name: '', defaultName: 'Grid', serverId: 'srv', cameraIds: source, createGrid, setGridCameras })
    source.push(3)
    expect(useGridStore.getState().grids.find((g) => g.id === saved.id)?.cameraIds).toEqual([1, 2])
  })
})
