import { expect, it } from 'vitest'
import { geocode } from '../src/geocode.ts'

const answering = (body: string, status = 200) => {
  const asked: { url: string; agent: string | null }[] = []
  const f = ((url: string, init?: RequestInit) => {
    asked.push({ url, agent: new Headers(init?.headers).get('User-Agent') })
    return Promise.resolve(new Response(body, { status }))
  }) as typeof fetch
  return { f, asked }
}
it('asks OpenStreetMap for the first place of that name, naming the program and nobody', async () => {
  const { f, asked } = answering('[{"display_name":"Bribie Island, Queensland","lat":"-27.0093","lon":"153.1339"}]')
  expect(await geocode(f, 'Bribie Island & airfield')).toEqual({ name: 'Bribie Island, Queensland', lat: -27.0093, lng: 153.1339 })
  expect(asked).toEqual([{ url: 'https://nominatim.openstreetmap.org/search?q=Bribie+Island+%26+airfield&format=jsonv2&limit=1', agent: 'TitanPlanner/0.1' }])
})
it('finds nothing, or says what went wrong, at most once a second', async () => {
  const start = Date.now()
  expect(await geocode(answering('[]').f, 'nowhere')).toBeNull()
  await expect(geocode(answering('', 503).f, 'x')).rejects.toThrow('503')
  expect(Date.now() - start).toBeGreaterThan(1500)
})
