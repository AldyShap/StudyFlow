import lightLogo from '../assets/brand/studyflow-light.png'
import darkLogo from '../assets/brand/studyflow-dark.png'
import icon from '../assets/brand/studyflow-icon.png'

export default function BrandLogo({ compactOnMobile = false }) {
  return (
    <span className={`brand-logo${compactOnMobile ? ' brand-logo-responsive' : ''}`} aria-hidden="true">
      <img className="brand-logo-light" src={lightLogo} alt="" width="1338" height="370" />
      <img className="brand-logo-dark" src={darkLogo} alt="" width="1338" height="370" />
      {compactOnMobile && <img className="brand-logo-icon" src={icon} alt="" width="256" height="256" />}
    </span>
  )
}
