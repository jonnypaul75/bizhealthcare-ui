export function VisitStatIcon({ paths }: { paths: string[] }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths.map((d) => <path key={d} d={d} />)}
    </svg>
  )
}

export const visitStatIcons = {
  calendar: ['M4 5h16v15H4z', 'M4 9h16', 'M8 3v4', 'M16 3v4'],
  check: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M8 12.5l2.5 2.5L16 9'],
  clock: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 7v6l4 2'],
  list: ['M8 4h8', 'M9 4a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2', 'M7 6H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-1', 'M9 12h6', 'M9 16h4'],
  cancel: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M9 9l6 6', 'M15 9l-6 6'],
  repeat: ['M17 2l4 4-4 4', 'M3 11V8a4 4 0 0 1 4-4h14', 'M7 22l-4-4 4-4', 'M21 13v3a4 4 0 0 1-4 4H3'],
  alert: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 8v5', 'M12 16h.01'],
}
