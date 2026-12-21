import { personalSections as sections, slug } from './assetNavigation'
import { EmployeeDesk } from './EmployeeDesk'
import { ModuleNav } from './ModuleNav'
import { Tickets } from './Tickets'
import type { Workspace } from './main'

export function PersonalAssets({
  data,
  open,
  section,
  route,
}: {
  section?: number
  route: string
  data: Workspace
  open: (page: string) => void
}) {
  const index =
    section ??
    Math.max(
      0,
      sections.findIndex((name) => 'personal-assets/' + slug(name) === route),
    )
  return (
    <>
      {section === undefined && (
        <ModuleNav
          label="My Assets"
          links={sections.map((name, i) => ({
            name,
            active: index === i,
            open: () => {
              location.hash = 'personal-assets/' + slug(name)
            },
          }))}
        />
      )}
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
