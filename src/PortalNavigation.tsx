import {
  Building2,
  ChartNoAxesCombined,
  Handshake,
  Headphones,
  Package,
  QrCode,
  UserRound,
  Users,
  Wallet,
} from 'lucide-react'
import { sidebarGroups } from './menuRegistry'

const cards = {
  Overview: ['Management Portal', ChartNoAxesCombined, 'Coordination'],
  'Sales & tender': ['CRM & Sales Portal', Handshake],
  'Projects & service': ['Projects & Support', Headphones],
  Purchasing: ['Procurement', Package],
  'Warehouse & assets': ['Asset Management', QrCode, 'IT assets'],
  Finance: ['Finance Portal', Wallet],
  People: ['HR & Employee Portal', Users, 'Employee app'],
  'Approvals & reporting': ['Approvals & Reports', UserRound],
  Administration: ['Administration', Building2],
} as const

export function PortalNavigation({
  pages,
  open,
}: {
  pages: string[]
  open: (page: string) => void
}) {
  const available = sidebarGroups(pages).flatMap((group) => {
    const config = cards[group.name as keyof typeof cards]
    if (!config) return []
    const [name, Icon, preferred] = config
    const page =
      preferred && group.pages.includes(preferred) ? preferred : group.pages[0]
    return [{ name, Icon, page }]
  })
  if (!available.length) return null
  return (
    <section className="card portalNavigation" aria-label="Your portals">
      <h2>Your portals</h2>
      <div>
        {available.map(({ Icon, name, page }) => (
          <button key={name} type="button" onClick={() => open(page)}>
            <Icon size={23} aria-hidden="true" />
            <span>{name}</span>
          </button>
        ))}
      </div>
    </section>
  )
}
