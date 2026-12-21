import type { ReactNode } from 'react'
import { Menu, X, type LucideIcon } from 'lucide-react'
import { useState, useEffect } from 'react'
import './workspace-navigation.css'

type MainLink = {
  name: string
  active: boolean
  open: () => void
  icon: LucideIcon
}
export function MainLinks({
  links,
  label = 'Main menu',
}: {
  links: MainLink[]
  label?: string
}) {
  return (
    <div className="links mainLinks" role="navigation" aria-label={label}>
      {links.map(({ name, active, open, icon: Icon }) => (
        <button
          type="button"
          key={name}
          className={active ? 'active' : ''}
          aria-current={active ? 'page' : undefined}
          aria-label={name}
          title={name}
          onClick={open}
        >
          <Icon size={17} aria-hidden />
          <span>{name}</span>
        </button>
      ))}
    </div>
  )
}
export function PortalShell({
  links,
  brand,
  footer,
  children,
}: {
  links: MainLink[]
  brand: ReactNode
  footer?: ReactNode
  children: ReactNode
}) {
  const [open, set] = useState(false)
  useEffect(() => {
    function close(e: KeyboardEvent) {
      if (e.key === 'Escape') set(false)
    }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [])
  return (
    <div className="portalLayout">
      <button
        className="portalToggle"
        aria-label="Menu"
        aria-expanded={open}
        onClick={() => set(!open)}
      >
        <Menu size={18} /> Menu
      </button>
      {open && (
        <button
          className="portalShade"
          aria-label="Close navigation"
          onClick={() => set(false)}
        />
      )}
      <aside className={'portalSidebar' + (open ? ' visible' : '')}>
        <button
          className="portalToggle"
          onClick={() => set(false)}
          aria-label="Close menu"
        >
          <X size={18} />
        </button>
        {brand}
        <MainLinks
          links={links.map((link) => ({
            ...link,
            open: () => {
              set(false)
              link.open()
            },
          }))}
        />
        {footer}
      </aside>
      <main>{children}</main>
    </div>
  )
}
export function PageActions({
  children,
  label = 'Page actions',
}: {
  children: ReactNode
  label?: string
}) {
  return (
    <div
      className="pageActions workspaceActions"
      role="group"
      aria-label={label}
    >
      {children}
    </div>
  )
}
