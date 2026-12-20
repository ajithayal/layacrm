import { useState } from 'react'
import { EmployeeDesk } from './EmployeeDesk'
import { ModuleNav } from './ModuleNav'
import { Tickets } from './Tickets'
import type { Workspace } from './main'

const sections = [
  'Overview',
  'My Assigned Assets',
  'Asset Details',
  'Request New Asset',
  'Support Tickets',
  'Asset Repair Request',
  'Asset Replacement Request',
  'Asset Return Request',
  'Asset Acknowledgement',
  'Asset Issue History',
]
export function PersonalAssets({
  data,
  open,
}: {
  data: Workspace
  open: (page: string) => void
}) {
  const [index, set] = useState(0)
  return (
    <>
      <ModuleNav
        label="My Assets"
        links={sections.map((name, i) => ({
          name,
          active: index === i,
          open: () => set(i),
        }))}
      />
      {index === 4 ? (
        <Tickets personal assetOnly records={[]} />
      ) : (
        <EmployeeDesk
          key={index}
          data={data}
          label={sections[index]}
          open={open}
          mode={index < 3 ? 'assets' : index === 9 ? 'assetHistory' : 'service'}
        />
      )}
    </>
  )
}
