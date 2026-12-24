import { lazy } from '../../../components/lazy.ts'
import type { Page } from '../../../shell/PagedScreen.tsx'

/** TP SoftwareConfig.cs: the one page of parameters (its Standard and Advanced Params, which it always hides, aren't here); also without a vehicle, for a file; with one, once its parameters are here. */
export const pages: Page[] = [
  {
    id: 'raw-params', title: 'Parameters', order: 80, needs: 'none', display: 'displayFullParamList', keywords: 'full parameter list settings write load save compare param file reset default',
    shown: ({ connected, params }) => !connected || params.size > 0, View: lazy(() => import('./RawParams.tsx')),
  },
]
