import { memo } from 'react'
import { EDGE_STYLES } from './graphStyles'

const TYPE_LABELS = { note: 'Заметка', project: 'Проект', task: 'Задача', goal: 'Цель' }
const FIELD_LABELS = {
  deadline: 'Срок', start_date: 'Начало', project_id: 'ID проекта', progress: 'Прогресс',
  month_period: 'Месяц', updated_at: 'Обновлено', priority: 'Приоритет',
}

function formatValue(value) {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'boolean') return value ? 'Да' : 'Нет'
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

function GraphInspector({ node, hiddenByFilters = false, onOpen, details, detailState = 'idle', detailError = '', projectProgress, relatedNodes = [], edges = [], onSelectRelated, onRetryDetails }) {
  if (!node) {
    return (
      <aside className="graph-inspector graph-inspector-empty" aria-label="Информация об элементе">
        <span className="graph-inspector-icon" aria-hidden="true">⌖</span>
        <h2>{hiddenByFilters ? 'Элемент скрыт фильтрами' : 'Выберите элемент'}</h2>
        <p>{hiddenByFilters
          ? 'Включите тип этого элемента в фильтрах, чтобы снова показать сведения.'
          : 'Нажмите на узел, чтобы посмотреть его сведения.'}</p>
      </aside>
    )
  }

  const connected = new Map(relatedNodes.map((relatedNode) => [relatedNode.id, relatedNode]))
  const selectedNode = details?.node ?? node
  const selectedMetadata = { ...(selectedNode.metadata ?? {}) }
  if (node.type === 'project' && projectProgress) {
    selectedMetadata.progress = projectProgress.progress
    selectedMetadata.total_tasks = projectProgress.total_tasks
    selectedMetadata.completed_tasks = projectProgress.completed_tasks
  }
  const displayedMetadata = Object.entries(selectedMetadata)
    .filter(([, value]) => value !== null && value !== undefined && value !== '')
  const relations = edges.map((edge) => {
    const incoming = edge.target === node.id
    const otherId = incoming ? edge.source : edge.target
    const relatedNode = connected.get(otherId)
    return { ...edge, relatedNode, direction: edge.directed ? (incoming ? 'Входящая' : 'Исходящая') : 'Неориентированная' }
  }).filter((edge) => edge.relatedNode && (edge.source === node.id || edge.target === node.id))

  return (
    <aside className="graph-inspector" aria-label="Информация об элементе">
      <p className="graph-inspector-selection">Выбранный элемент</p>
      <div className={`graph-inspector-type type-${node.type}`}>
        <span aria-hidden="true">{node.type === 'note' ? '▤' : node.type === 'project' ? '▧' : node.type === 'task' ? '◇' : '⬡'}</span>
        {TYPE_LABELS[node.type] ?? 'Элемент'}
      </div>
      <h2>{selectedNode.title || 'Без названия'}</h2>
      {selectedNode.status && <div className="graph-inspector-status">{selectedNode.status}</div>}
      {selectedNode.description && <p className="graph-inspector-description">{selectedNode.description}</p>}
      <dl className="graph-inspector-metadata">
        {selectedNode.created_at && <div><dt>Создано</dt><dd>{formatValue(selectedNode.created_at)}</dd></div>}
        {displayedMetadata.map(([key, value]) => (
          <div key={key}><dt>{FIELD_LABELS[key] ?? key.replaceAll('_', ' ')}</dt><dd>{formatValue(value)}</dd></div>
        ))}
      </dl>
      {node.type === 'project' && !projectProgress && detailState === 'ready' && (
        <p className="graph-inspector-note">Прогресс проекта пока недоступен.</p>
      )}
      {detailState === 'loading' && <p className="graph-inspector-note" role="status">Загружаем связи…</p>}
      {detailState === 'error' && <div className="graph-inspector-note" role="status">
        <p>{detailError || 'Не удалось загрузить связи.'}</p>
        <button className="graph-inspector-retry" type="button" onClick={onRetryDetails}>Повторить загрузку</button>
      </div>}
      {detailState === 'ready' && (
        <section className="graph-inspector-relations" aria-label="Связанные элементы">
          <h3>Связанные элементы <span>{relations.length}</span></h3>
          {relations.length ? (
            <ul>
              {relations.map((relation) => (
                <li key={relation.id}>
                  <button type="button" className="graph-related-node" onClick={() => onSelectRelated?.(relation.relatedNode)}>
                    <strong>{relation.relatedNode.title || 'Без названия'}</strong>
                    <span>{TYPE_LABELS[relation.relatedNode.type] ?? 'Элемент'}</span>
                  </button>
                  <span className="graph-related-edge">
                    {relation.direction} · {EDGE_STYLES[relation.type]?.label ?? relation.type}
                  </span>
                </li>
              ))}
            </ul>
          ) : <p>Связей пока нет.</p>}
        </section>
      )}
      {node.navigation_target && (
        <button className="primary-button graph-inspector-open" type="button" onClick={() => onOpen(node)}>
          Открыть элемент <span aria-hidden="true">↗</span>
        </button>
      )}
    </aside>
  )
}

export default memo(GraphInspector)
