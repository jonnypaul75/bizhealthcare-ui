import loaderImage from '../assets/healthcare-loader.svg'

export function LoadingIndicator({ label = 'Loading', compact = false }: { label?: string; compact?: boolean }) {
  return (
    <span className={`loading-indicator${compact ? ' compact' : ''}`} role="status" aria-label={label}>
      <img src={loaderImage} alt="" />
    </span>
  )
}
