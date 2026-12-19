import { PrescriptionIcon } from './PrescriptionIcon'
import { WhatsAppMedicalIcon } from './WhatsAppMedicalIcon'

export type ActionIconName = 'view' | 'profile' | 'whatsapp' | 'email' | 'edit' | 'remove' | 'vitals' | 'prescription'

export function ActionIcon({ name }: { name: ActionIconName }) {
  if (name === 'prescription') {
    return <PrescriptionIcon className={`action-button-icon action-button-icon-${name}`} size={14} />
  }
  if (name === 'whatsapp') {
    return <WhatsAppMedicalIcon className={`action-button-icon action-button-icon-${name}`} size={14} />
  }

  return (
    <svg
      className={`action-button-icon action-button-icon-${name}`}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {name === 'view' && (
        <>
          <path d="M2 10s2.8-5 8-5 8 5 8 5-2.8 5-8 5-8-5-8-5Z" />
          <circle cx="10" cy="10" r="2" />
        </>
      )}
      {name === 'profile' && (
        <>
          <circle cx="10" cy="6" r="3" />
          <path d="M4.5 17v-1.2a5.5 5.5 0 0 1 11 0V17z" />
        </>
      )}
      {name === 'email' && (
        <>
          <rect x="2.5" y="4.5" width="15" height="11" rx="1.5" />
          <path d="m3.5 6 6.5 5 6.5-5" />
        </>
      )}
      {name === 'edit' && (
        <>
          <path d="m3 14.8-.7 3 3-.7L16 7.4 12.6 4 3 14.8Z" />
          <path d="m11.6 5 3.4 3.4M3 18h14" />
        </>
      )}
      {name === 'remove' && (
        <>
          <path d="M3.5 5.5h13M8 5.5V3.8h4v1.7m3.3 0-.8 10.7H5.5L4.7 5.5" />
          <path d="M8 8.5v5m4-5v5" />
        </>
      )}
      {name === 'vitals' && (
        <>
          <path d="M2 10h3l1.5-3.5L10 14l2.2-5 1.4 2H18" />
          <path d="M10 18s-6.5-3.8-6.5-8.5A3.5 3.5 0 0 1 10 7a3.5 3.5 0 0 1 6.5 2.5c0 4.7-6.5 8.5-6.5 8.5Z" />
        </>
      )}
    </svg>
  )
}
