/** What the link host knows of each vehicle for the 3D map. */
import { useEffect } from 'react'
import { create } from 'zustand'
import type { SceneVehicle } from '@tgcs/core/api/map3d.ts'
import { link } from '../stores/index.ts'

const useScene = create<{ vehicles: readonly SceneVehicle[] }>(() => ({ vehicles: [] }))
export function useSceneVehicles(): readonly SceneVehicle[] {
  useEffect(() => {
    const ask = () => {
      // the made-up link behind ?fake has no such method, and the map then goes by the positions alone
      link.call('map3d.vehicles', {}).then((vehicles) => useScene.setState({ vehicles }), () => undefined)
    }
    ask()
    const off = [link.on('map3d', (vehicles) => useScene.setState({ vehicles })), link.onAttach(ask)]
    return () => { for (const o of off) o() }
  }, [])
  return useScene((s) => s.vehicles)
}
