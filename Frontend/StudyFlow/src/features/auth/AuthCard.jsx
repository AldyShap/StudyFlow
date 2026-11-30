export default function AuthCard({ title, description, children, footer }) {
  return (
    <section className="page-placeholder auth-card">
      <p className="eyebrow">StudyFlow</p>
      <h1>{title}</h1>
      {description && <p className="muted auth-description">{description}</p>}
      {children}
      {footer && <div className="auth-footer">{footer}</div>}
    </section>
  )
}
