import loaderImage from '../assets/healthcare-loader.svg'

export function LoadingIndicator({ label = 'Loading', compact = false, centered = false }: { label?: string; compact?: boolean; centered?: boolean }) {
  return (
    <span className={`loading-indicator${compact ? ' compact' : ''}${centered ? ' centered' : ''}`} role="status" aria-label={label}>
      <img src={loaderImage} alt="" />
    </span>
  )
}
