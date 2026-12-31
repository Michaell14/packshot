import { Component, type ReactNode } from 'react'
import { Button } from '@/ui'
import s from './app.module.css'

interface Props {
  name: string
  children: ReactNode
  /** Another way on where all of the page is gone and the fault would only happen again. */
  instead?: { label: string; onSelect(): Promise<unknown> }
}

/** Keeps a fault in one part of the editor from taking the picture, and unsaved work, down with it. */
export class Boundary extends Component<Props, { failed: boolean }> {
  override state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  override render() {
    const { name, children, instead } = this.props
    if (!this.state.failed) return children
    const again = () => this.setState({ failed: false })
    return (
      <div className={s.fault} role="alert" data-page={!!instead || undefined}>
        <span>{name} stopped working. Your project is safe.</span>
        <Button onClick={again}>Try again</Button>
        {instead && <Button onClick={() => instead.onSelect().then(again, again)}>{instead.label}</Button>}
      </div>
    )
  }
}
