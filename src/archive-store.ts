import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'
import { archiveDesk, type ArchiveDeskState } from './core/archiveDesk'

const archiveStore = createStore(() => ({ desk: archiveDesk.state() as ArchiveDeskState }))
archiveDesk.subscribe(() => archiveStore.setState({ desk: archiveDesk.state() }))

export function useArchiveDesk(): ArchiveDeskState {
  return useStore(archiveStore).desk
}

export { archiveDesk }
