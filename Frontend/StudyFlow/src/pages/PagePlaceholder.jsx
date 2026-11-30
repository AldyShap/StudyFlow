export default function PagePlaceholder({ title, description = 'Раздел подготовлен для дальнейшей реализации.' }) {
  return (
    <section className="page-placeholder">
      <p className="eyebrow">StudyFlow</p>
      <h1>{title}</h1>
      <p className="muted">{description}</p>
    </section>
  )
}
