import { Component, type ReactNode } from 'react'
import { Button } from '../components/Button.tsx'
import { EmptyState } from '../components/EmptyState.tsx'
import { showError } from '../components/dialogs.tsx'
import { named } from '../analytics/events.ts'
import { track } from '../analytics/track.ts'

/** A screen that fails takes itself down, not the frame around it: the link, the mode and the arm state stay in sight. */
export class ErrorBoundary extends Component<{ name: string; children: ReactNode }, { error: Error | undefined }> {
  override state = { error: undefined as Error | undefined }
  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) }
  }
  override componentDidCatch(e: unknown) {
    track(named(this.props.name, 'crashed'), { part: this.props.name, error: e instanceof Error ? `${e.name}: ${e.message}`.slice(0, 200) : 'other' })
  }
  override render() {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <div className="body">
        <div className="pn grow">
          <EmptyState icon="warn" title={`${this.props.name} stopped working`} actions={<>
            <Button variant="primary" onClick={() => this.setState({ error: undefined })}>Open it again</Button>
            <Button onClick={() => void showError(`${this.props.name} stopped working`, error)}>Show the error</Button>
          </>}>{error.message}</EmptyState>
        </div>
      </div>
    )
  }
}
