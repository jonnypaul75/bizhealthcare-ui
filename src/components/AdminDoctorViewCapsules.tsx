export type AdminDoctorViewScope = 'all' | 'mine'
export type AdminDoctorViewArea = 'schedule' | 'invoices'

const labels: Record<AdminDoctorViewArea, { all: string; mine: string }> = {
  schedule: { all: 'All schedule', mine: 'My schedule' },
  invoices: { all: 'All invoices', mine: 'My invoices' },
}

export function AdminDoctorViewCapsules({
  area,
  value,
  onChange,
}: {
  area: AdminDoctorViewArea
  value: AdminDoctorViewScope
  onChange: (scope: AdminDoctorViewScope) => void
}) {
  return (
    <div
      className="admin-doctor-view-capsules"
      role="tablist"
      aria-label={`${area} view`}
    >
      {(['all', 'mine'] as const).map((scope) => (
        <button
          key={scope}
          type="button"
          role="tab"
          aria-selected={value === scope}
          className={value === scope ? 'active' : ''}
          onClick={() => onChange(scope)}
        >
          {labels[area][scope]}
        </button>
      ))}
    </div>
  )
}
