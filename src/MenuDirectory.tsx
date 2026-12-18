import { useState } from 'react'
import { ArrowUpRight, Search } from 'lucide-react'
import type { MenuGroup, MenuItem } from './menuRegistry'
import './menu.css'

export function MenuDirectory({
  groups,
  open,
}: {
  groups: MenuGroup[]
  open: (item: MenuItem) => void
}) {
  const [query, filter] = useState('')
  const [section, select] = useState('')
  const search = query.trim().toLowerCase()
  const matches = groups
    .filter((group) => !section || section === group.id)
    .map((group) => ({
      ...group,
      items: group.items.filter((item) =>
        [group.name, item.label, item.route?.[0]]
          .join(' ')
          .toLowerCase()
          .includes(search),
      ),
    }))
    .filter((group) => group.items.length)
  return (
    <div className="menuDirectory">
      <section className="card menuFilters">
        <label>
          <Search size={17} aria-hidden="true" /> Search menus
          <input
            value={query}
            onChange={(event) => filter(event.target.value)}
          />
        </label>
        <label>
          Workspace
          <select
            value={section}
            onChange={(event) => select(event.target.value)}
          >
            <option value="">All available workspaces</option>
            {groups.map((group) => (
              <option key={group.id} value={group.id}>
                {group.name}
              </option>
            ))}
          </select>
        </label>
      </section>
      {matches.map((group) => (
        <section className="card" key={group.id}>
          <h2>{group.name}</h2>
          <div className="menuEntries">
            {group.items.map((item) => (
              <button type="button" key={item.id} onClick={() => open(item)}>
                <span>{item.label}</span>
                <ArrowUpRight size={16} aria-hidden="true" />
              </button>
            ))}
          </div>
        </section>
      ))}
      {!matches.length && (
        <p className="card">No available menus match your search.</p>
      )}
    </div>
  )
}
