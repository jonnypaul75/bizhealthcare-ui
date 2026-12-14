import { useEffect, useState } from 'react'
import { accentPair, applyAccent, applyMode, currentAccent, currentMode, themeColors, themeEvent, type ColorMode } from '../theme'

export function ThemeScreen() {
  return (
    <>
      <header className="page-head">
        <div>
          <p className="eyebrow">Appearance</p>
          <h1>Theme</h1>
          <p>Choose light or dark, and the color used by buttons, menus, and charts. Saved to your account.</p>
        </div>
      </header>
      <ThemePreferences />
    </>
  )
}

export function ThemePreferences() {
  const [mode, setMode] = useState<ColorMode>(currentMode())
  const [accent, setAccent] = useState(currentAccent())

  useEffect(() => {
    const sync = () => {
      setMode(currentMode())
      setAccent(currentAccent())
    }
    window.addEventListener(themeEvent, sync)
    return () => window.removeEventListener(themeEvent, sync)
  }, [])

  return (
    <>
      <section className="panel">
        <div className="panel-heading"><div><h2>Mode</h2><p>Saved for your login only — other users keep their own theme.</p></div></div>
        <div className="theme-choices">
          {(['dark', 'light'] as ColorMode[]).map((choice) => (
            <button className={mode === choice ? 'theme-choice selected' : 'theme-choice'} type="button" key={choice} onClick={() => applyMode(choice)}>
              <strong>{choice === 'dark' ? 'Dark' : 'Light'}</strong>
              <span>{choice === 'dark' ? 'Navy console' : 'Light console'}</span>
            </button>
          ))}
        </div>
      </section>
      <section className="panel">
        <div className="panel-heading"><div><h2>Color</h2><p>One color updates the selected menu item, the primary buttons, and the progress line.</p></div></div>
        <div className="swatches">
          {themeColors.map((color) => {
            const selected = accent.accent.toLowerCase() === color.accent.toLowerCase()
            return (
              <button className={selected ? 'swatch selected' : 'swatch'} type="button" key={color.name} aria-label={color.name} title={color.name} style={{ background: `linear-gradient(135deg, ${color.accent}, ${color.accent2})` }} onClick={() => applyAccent(color.accent, color.accent2)} />
            )
          })}
          <label className="swatch custom">
            Custom
            <input type="color" aria-label="Custom theme color" value={accent.accent} onChange={(event) => { const pair = accentPair(event.target.value); applyAccent(pair.accent, pair.accent2) }} />
          </label>
        </div>
        <div className="theme-preview">
          <button className="primary-button" type="button">Primary button</button>
          <span className="count-pill">Selected item</span>
        </div>
      </section>
    </>
  )
}
