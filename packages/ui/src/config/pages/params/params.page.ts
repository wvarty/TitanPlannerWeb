import { lazy } from '../../../components/lazy.ts'
import type { Page } from '../../../shell/PagedScreen.tsx'

/** TP SoftwareConfig.cs: the whole list also without a vehicle, for a file; with one, once its parameters are here. */
export const pages: Page[] = [
  // TP has these two hidden since its layouts; the design has them
  { id: 'standard-params', title: 'Standard Params', order: 40, keywords: 'friendly parameters settings', shown: ({ params }) => params.size > 0, View: lazy(() => import('./Standard.tsx')) },
  { id: 'advanced-params', title: 'Advanced Params', order: 50, keywords: 'friendly parameters settings tuning', shown: ({ params }) => params.size > 0, View: lazy(() => import('./Advanced.tsx')) },
  {
    id: 'raw-params', title: 'Full Parameter List', order: 80, needs: 'none', display: 'displayFullParamList', keywords: 'parameters write load save compare param file reset default',
    shown: ({ connected, params }) => !connected || params.size > 0, View: lazy(() => import('./RawParams.tsx')),
  },
]
