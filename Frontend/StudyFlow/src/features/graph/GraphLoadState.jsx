export default function GraphLoadState({ state, message, onRetry }) {
  if (state === 'loading') {
    return <div className="graph-state" role="status"><span className="graph-state-spinner" />Загружаем граф…</div>
  }
  if (state === 'error') {
    return (
      <div className="graph-state graph-state-error" role="alert">
        <h2>Не удалось загрузить граф</h2>
        <p>{message}</p>
        <button className="secondary-button" type="button" onClick={onRetry}>Попробовать снова</button>
      </div>
    )
  }
  return (
    <div className="graph-state graph-state-empty" role="status">
      <span aria-hidden="true">◎</span>
      <h2>Граф пока пуст</h2>
      <p>Когда в StudyFlow появятся заметки, проекты, задачи или цели, они отобразятся здесь.</p>
    </div>
  )
}
