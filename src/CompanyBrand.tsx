import { useId } from 'react'
import './companyBrand.css'

type Profile = Record<string, string> | undefined
export const logoLayouts = [
  ['both', 'Logo and company name'],
  ['logo', 'Logo only'],
  ['name', 'Company name only'],
] as const
export const logoPositions = [
  ['left', 'Left of name'],
  ['right', 'Right of name'],
  ['top', 'Above name'],
  ['bottom', 'Below name'],
] as const

export function brandMode(profile: Profile) {
  return profile?.brandMode || (profile ? 'logo' : 'both')
}

export function showBrandName(profile: Profile) {
  return brandMode(profile) !== 'logo'
}

export function companyName(profile: Profile, fallback = 'LAYA CRM') {
  if (
    profile?.slug === 'layatech-demo' &&
    profile.display === 'Laya Tech Pvt. Ltd. · Demo'
  ) {
    return 'Laya Tech Pvt. Ltd.'
  }
  return profile?.display || fallback
}

export function CompanyBrand({
  profile,
  className = '',
  preview = false,
}: {
  profile?: Profile
  className?: string
  preview?: boolean
}) {
  const name = companyName(profile)
  const mode = brandMode(profile)
  const position = profile?.logoPosition || 'left'
  const logoOnly = mode === 'logo'
  const showLogo = mode !== 'name'
  return (
    <div
      className={`companyBrand identity ${className}`}
      data-brand-mode={mode}
      data-logo-position={position}
      aria-label={preview ? 'Live branding preview' : undefined}
      role={preview ? 'region' : undefined}
    >
      {showLogo &&
        (profile?.logo ? (
          <img
            className="companyBrandImage"
            src={profile.logo}
            alt={logoOnly ? name : ''}
          />
        ) : (
          <span
            className="gem"
            role={logoOnly ? 'img' : undefined}
            aria-label={logoOnly ? name : undefined}
            aria-hidden={!logoOnly}
          >
            <i />
            <i />
            <i />
            <i />
          </span>
        ))}
      {!logoOnly && <span className="companyBrandName">{name}</span>}
    </div>
  )
}

export function BrandingControls({
  profile,
  update,
}: {
  profile: Record<string, string>
  update: (field: string, value: string) => void
}) {
  const id = useId()
  return (
    <div className="brandingControls">
      <label htmlFor={id + '-mode'}>Show in company header</label>
      <select
        id={id + '-mode'}
        value={brandMode(profile)}
        onChange={(event) => update('brandMode', event.target.value)}
      >
        {logoLayouts.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
      <label htmlFor={id + '-position'}>Logo position</label>
      <select
        id={id + '-position'}
        value={profile.logoPosition || 'left'}
        disabled={brandMode(profile) !== 'both'}
        onChange={(event) => update('logoPosition', event.target.value)}
      >
        {logoPositions.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
      <h4>Live preview</h4>
      <CompanyBrand profile={profile} className="brandPreview" preview />
      {brandMode(profile) === 'logo' && !profile.logo && (
        <p>Upload a logo to replace the default LAYA mark.</p>
      )}
    </div>
  )
}
