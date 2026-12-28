import BrandLogo from '../../components/BrandLogo'

export default function AuthCard({ title, description, children, footer }) {
  return (
    <section className="page-placeholder auth-card">
      <div className="auth-brand" role="img" aria-label="StudyFlow"><BrandLogo /></div>
      <h1>{title}</h1>
      {description && <p className="muted auth-description">{description}</p>}
      {children}
      {footer && <div className="auth-footer">{footer}</div>}
    </section>
  )
}
