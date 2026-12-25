import { useEffect, useRef, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import './inventory-menus.css'

export function InventoryActions({ children }: { children: ReactNode }) {
  const menu = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const node = menu.current!
    function dismiss(event: Event) {
      if (!node.contains(event.target as Node)) node.open = false
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('focusin', dismiss)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('focusin', dismiss)
    }
  }, [])

  return (
    <details
      ref={menu}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && event.currentTarget.open) {
          event.currentTarget.open = false
          event.currentTarget.querySelector('summary')?.focus()
        }
      }}
    >
      <summary className="primary">
        Actions <ChevronDown size={16} />
      </summary>
      <div
        className="inventoryChoices"
        onClick={(event) => {
          if ((event.target as Element).closest('a,button') && menu.current)
            menu.current.open = false
        }}
      >
        {children}
      </div>
    </details>
  )
}
