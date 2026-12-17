import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'

import { LoadingIndicator } from './LoadingIndicator'

export type ComboboxOption = { value: string; label: string; searchText?: string }

type ComboboxProps = {
  value: string
  options: ComboboxOption[]
  onChange: (value: string) => void
  placeholder?: string
  required?: boolean
  disabled?: boolean
  allowClear?: boolean
  className?: string
  onQueryChange?: (query: string) => void
  allowCustomValue?: boolean
  customValueLabel?: (query: string) => string
  minQueryLength?: number
  loading?: boolean
  emptyMessage?: string
  autoComplete?: string
  'aria-label'?: string
}

type MenuBox = { top: number; left: number; width: number; maxHeight: number }

function normalize(text: string) {
  return text.trim().toLowerCase()
}

export function Combobox({
  value,
  options,
  onChange,
  placeholder = 'Search…',
  required = false,
  disabled = false,
  allowClear,
  className,
  onQueryChange,
  allowCustomValue = false,
  customValueLabel,
  minQueryLength = 0,
  loading = false,
  emptyMessage,
  autoComplete,
  'aria-label': ariaLabel,
}: ComboboxProps) {
  const listId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const [box, setBox] = useState<MenuBox | null>(null)

  const selected = useMemo(() => options.find((option) => option.value === value) ?? null, [options, value])
  const canClear = allowClear ?? !required
  const filtered = useMemo(() => {
    const needle = normalize(query)
    if (!needle) return options
    const phoneNeedle = needle.replace(/\D/g, '')
    return options.filter((option) => {
      const searchable = normalize(`${option.label} ${option.value} ${option.searchText ?? ''}`)
      const phoneDigits = (option.searchText ?? '').replace(/\D/g, '')
      return searchable.includes(needle) || (phoneNeedle.length > 0 && phoneDigits.includes(phoneNeedle))
    })
  }, [options, query])
  const canShowOptions = normalize(query).length >= minQueryLength
  const customOption = allowCustomValue &&
    customValueLabel &&
    canShowOptions &&
    !loading &&
    normalize(query).length > 0 &&
    !options.some((option) => normalize(option.value) === normalize(query))
      ? { value: query.trim(), label: customValueLabel(query.trim()) }
      : null
  const menuOptions = customOption ? [...filtered, customOption] : filtered

  function placeMenu() {
    const root = rootRef.current
    if (!root) return
    const rect = root.getBoundingClientRect()
    const estimatedHeight = menuOptions.length === 0 || !canShowOptions
      ? 60
      : Math.min(240, menuOptions.length * 34 + 14)
    const spaceBelow = Math.max(0, window.innerHeight - rect.bottom - 8)
    const spaceAbove = Math.max(0, rect.top - 8)
    const openUp = spaceBelow < estimatedHeight && spaceAbove > spaceBelow
    const availableSpace = openUp ? spaceAbove : spaceBelow
    const menuHeight = Math.min(estimatedHeight, Math.max(0, availableSpace - 4))
    setBox({
      top: openUp ? rect.top - menuHeight - 4 : rect.bottom + 4,
      left: rect.left,
      width: rect.width,
      maxHeight: Math.max(0, availableSpace - 4),
    })
  }

  useLayoutEffect(() => {
    if (!open) return
    placeMenu()
    const onScroll = () => placeMenu()
    window.addEventListener('resize', onScroll)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      window.removeEventListener('resize', onScroll)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [open, menuOptions.length, canShowOptions, loading])

  useEffect(() => {
    if (!open) return
    function onDoc(event: MouseEvent) {
      const target = event.target as Node
      if (rootRef.current?.contains(target) || listRef.current?.contains(target)) return
      setOpen(false)
      setQuery('')
      onQueryChange?.('')
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [open, onQueryChange])

  useEffect(() => {
    if (!open) return
    setActive(0)
  }, [query, open])

  useEffect(() => {
    inputRef.current?.setCustomValidity(required && !value ? 'Please select an option.' : '')
  }, [required, value])

  function openMenu(nextQuery = '') {
    if (disabled) return
    setQuery(nextQuery)
    setOpen(true)
    setActive(0)
    onQueryChange?.(nextQuery)
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  function pick(option: ComboboxOption) {
    onChange(option.value)
    setOpen(false)
    setQuery('')
    onQueryChange?.('')
    inputRef.current?.blur()
  }

  function clear() {
    onChange('')
    setQuery('')
    setOpen(false)
    onQueryChange?.('')
    inputRef.current?.focus()
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (disabled) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (!open) openMenu(query)
      else setActive((index) => Math.min(index + 1, Math.max(menuOptions.length - 1, 0)))
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (!open) openMenu(query)
      else setActive((index) => Math.max(index - 1, 0))
      return
    }
    if (event.key === 'Enter') {
      if (open && menuOptions[active]) {
        event.preventDefault()
        pick(menuOptions[active])
      }
      return
    }
    if (event.key === 'Escape') {
      if (open) {
        event.preventDefault()
        event.stopPropagation()
        setOpen(false)
        setQuery('')
        onQueryChange?.('')
      }
      return
    }
    if (event.key === 'Tab') {
      setOpen(false)
      setQuery('')
      onQueryChange?.('')
    }
  }

  const showValue = open ? query : (selected?.label ?? (allowCustomValue ? value : ''))
  const emptyHint = normalize(query).length < minQueryLength
    ? `Type at least ${minQueryLength} characters`
    : emptyMessage ?? (options.length === 0 ? 'No options' : 'No matches')

  return (
    <div className={`combobox${open ? ' is-open' : ''}${className ? ` ${className}` : ''}`} ref={rootRef}>
      <div className={`combobox-control${disabled ? ' is-disabled' : ''}`}>
        <input
          ref={inputRef}
          type="text"
          autoComplete={autoComplete}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-label={ariaLabel}
          disabled={disabled}
          required={required}
          placeholder={open && selected && !query ? selected.label : placeholder}
          value={showValue}
          onChange={(event) => {
            const next = event.target.value
            setQuery(next)
            if (!open) setOpen(true)
            onQueryChange?.(next)
            if (allowCustomValue) onChange(next)
            else if (value && selected && next !== selected.label) onChange('')
          }}
          onFocus={() => openMenu(allowCustomValue ? value : query)}
          onClick={() => { if (!open) openMenu(allowCustomValue ? value : query) }}
          onKeyDown={onKeyDown}
        />
        {canClear && value && !disabled ? (
          <button type="button" className="combobox-clear" aria-label="Clear" onClick={clear}>×</button>
        ) : null}
        <button
          type="button"
          className="combobox-toggle"
          tabIndex={-1}
          aria-label={open ? 'Close options' : 'Open options'}
          disabled={disabled}
          onClick={() => {
            if (open) {
              setOpen(false)
              setQuery('')
              onQueryChange?.('')
            } else {
              openMenu(allowCustomValue ? value : '')
            }
          }}
        >
          <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden>
            <path d="M5.5 7.5 10 12l4.5-4.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>
      {open && box && createPortal(
        <div
          ref={listRef}
          id={listId}
          className="combobox-menu"
          role="listbox"
          style={{ top: box.top, left: box.left, width: box.width, maxHeight: box.maxHeight }}
        >
          {menuOptions.length === 0 || !canShowOptions ? (
            <div className="combobox-empty">{loading ? <LoadingIndicator label="Searching options" compact /> : emptyHint}</div>
          ) : menuOptions.map((option, index) => (
            <button
              type="button"
              key={option.value || `opt-${index}`}
              role="option"
              aria-selected={option.value === value}
              className={`combobox-option${index === active ? ' is-active' : ''}${option.value === value ? ' is-selected' : ''}`}
              onMouseEnter={() => setActive(index)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => pick(option)}
            >
              <span>{option.label}</span>
            </button>
          ))}
        </div>,
        document.body,
      )}
    </div>
  )
}
