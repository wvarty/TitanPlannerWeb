import { setWorkerUrl } from 'maplibre-gl'
import url from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'

// MapLibre looks for its worker beside itself, and only over http: the app is served from app://, and bundled
setWorkerUrl(url)
