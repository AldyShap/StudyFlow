import { useCallback, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import GraphCanvas from '../features/graph/GraphCanvas'
import { EDGE_STYLES, NODE_STYLES } from '../features/graph/graphStyles'
import { filterGraphEdges, filterGraphNodes } from '../features/graph/graphFilters'
import { searchGraphNodes } from '../features/graph/graphSearch'
import { GRAPH_ZOOM_STEP, INITIAL_GRAPH_VIEW } from '../features/graph/graphView'
import GraphInspector from '../features/graph/GraphInspector'
import GraphLoadState from '../features/graph/GraphLoadState'
import { useGraphData } from '../features/graph/useGraphData'
import { useGraphNodeDetails } from '../features/graph/useGraphNodeDetails'
import '../features/graph/graph.css'

const NODE_FILTER_ORDER = ['note', 'task', 'project', 'goal']
const DEFAULT_NODE_FILTERS = { note: true, task: true, project: true, goal: true }
const RELATIONSHIP_FILTER_ORDER = Object.keys(EDGE_STYLES)
const DEFAULT_RELATIONSHIP_FILTERS = Object.fromEntries(RELATIONSHIP_FILTER_ORDER.map((type) => [type, true]))

export default function NotesGraphPage({ initialRenderer = 'canvas' } = {}) {
  const navigate = useNavigate()
  const canvasRef = useRef(null)
  const [selectedNodeId, setSelectedNodeId] = useState(null)
  const [selectedNodeData, setSelectedNodeData] = useState(null)
  const [enabledNodeTypes, setEnabledNodeTypes] = useState(() => ({ ...DEFAULT_NODE_FILTERS }))
  const [enabledRelationshipTypes, setEnabledRelationshipTypes] = useState(() => ({ ...DEFAULT_RELATIONSHIP_FILTERS }))
  const [searchQuery, setSearchQuery] = useState('')
  const [zoomScale, setZoomScale] = useState(INITIAL_GRAPH_VIEW.k)
  const [renderer, setRenderer] = useState(initialRenderer)
  const {
    canonicalGraph, page, currentPageState, nodes, renderEdges, totalNodes, offset,
    loadState, loadError, retry, loadNext, loadPrevious,
  } = useGraphData()
  const enabledTypeSet = useMemo(
    () => new Set(NODE_FILTER_ORDER.filter((type) => enabledNodeTypes[type])),
    [enabledNodeTypes],
  )
  const enabledRelationshipTypeSet = useMemo(
    () => new Set(RELATIONSHIP_FILTER_ORDER.filter((type) => enabledRelationshipTypes[type])),
    [enabledRelationshipTypes],
  )
  const visibleNodes = useMemo(() => filterGraphNodes(nodes, enabledTypeSet), [nodes, enabledTypeSet])
  const visibleEdges = useMemo(() => filterGraphEdges(renderEdges, visibleNodes, enabledRelationshipTypeSet),
    [renderEdges, visibleNodes, enabledRelationshipTypeSet])
  const visibleGraph = useMemo(() => ({ nodes: visibleNodes, edges: visibleEdges }), [visibleNodes, visibleEdges])
  const searchResults = useMemo(
    () => searchGraphNodes(nodes, searchQuery, enabledTypeSet),
    [nodes, searchQuery, enabledTypeSet],
  )
  const selectedNode = canonicalGraph.nodes.get(selectedNodeId)
    ?? (selectedNodeData?.id === selectedNodeId ? selectedNodeData : null)
  const selectedNodeIsVisible = Boolean(selectedNode && enabledTypeSet.has(selectedNode.type))
  const inspectorNode = selectedNodeIsVisible ? selectedNode : null
  const canvasSelectionId = selectedNodeIsVisible && visibleGraph.nodes.some((item) => item.id === selectedNodeId)
    ? selectedNodeId : null
  const nodeDetails = useGraphNodeDetails(selectedNode?.id ?? null, selectedNode?.type)
  const enabledTypeCount = enabledTypeSet.size
  const relatedNodes = useMemo(() => {
    const unique = new Map()
    for (const related of nodeDetails.details?.related_nodes ?? []) {
      if (related.id !== selectedNodeId && !unique.has(related.id)) unique.set(related.id, related)
    }
    return [...unique.values()]
  }, [nodeDetails.details, selectedNodeId])
  const detailEdges = useMemo(() => {
    const unique = new Map()
    for (const edge of nodeDetails.details?.edges ?? []) {
      if (!unique.has(edge.id)) unique.set(edge.id, edge)
    }
    return [...unique.values()]
  }, [nodeDetails.details])

  const openNode = useCallback((node) => {
    if (!node) return
    const [, rawId] = node.id.split(':')
    const destination = node.type === 'note' ? `/notes?note=${rawId}`
      : node.type === 'task' ? `/tasks?edit=${rawId}`
        : node.navigation_target || (node.type === 'project' ? `/projects/${rawId}` : '/goals')
    if (destination) navigate(destination)
  }, [navigate])

  const selectNode = useCallback((node) => {
    setSelectedNodeId(node?.id ?? null)
    setSelectedNodeData(node ?? null)
  }, [])

  const selectSearchResult = useCallback((node) => {
    selectNode(node)
    canvasRef.current?.centerOnNode(node.id)
  }, [selectNode])

  const moveSearchSelection = useCallback((direction) => {
    if (!searchResults.length) return
    const currentIndex = searchResults.findIndex((node) => node.id === selectedNodeId)
    const startIndex = currentIndex < 0 ? (direction > 0 ? -1 : 0) : currentIndex
    const nextIndex = (startIndex + direction + searchResults.length) % searchResults.length
    selectSearchResult(searchResults[nextIndex])
  }, [searchResults, selectedNodeId, selectSearchResult])

  if (loadState !== 'ready') {
    return (
      <section className="knowledge-graph-page" aria-labelledby="graph-title">
        <header className="knowledge-graph-header">
          <div><p className="eyebrow">Пространство знаний</p><h1 id="graph-title">Граф знаний</h1></div>
          <Link className="secondary-button graph-back-link" to="/notes">К заметкам</Link>
        </header>
        <GraphLoadState state={loadState} message={loadError} onRetry={retry} />
      </section>
    )
  }

  if (!nodes.length) {
    return (
      <section className="knowledge-graph-page" aria-labelledby="graph-title">
        <header className="knowledge-graph-header">
          <div><p className="eyebrow">Пространство знаний</p><h1 id="graph-title">Граф знаний</h1></div>
          <Link className="secondary-button graph-back-link" to="/notes">К заметкам</Link>
        </header>
        <GraphLoadState state="empty" />
      </section>
    )
  }

  return (
    <section className="knowledge-graph-page" aria-labelledby="graph-title">
      <header className="knowledge-graph-header">
        <div><p className="eyebrow">Пространство знаний</p><h1 id="graph-title">Граф знаний</h1>
          <p>Связи между заметками, проектами, задачами и целями</p></div>
        <Link className="secondary-button graph-back-link" to="/notes">К заметкам</Link>
      </header>

      <div className="graph-toolbar" aria-label="Инструменты графа">
        <div className="graph-toolbar-summary">
          <span className="graph-live-indicator" />
          <strong>{totalNodes}</strong> элементов
          <span className="graph-toolbar-range">Загружено {nodes.length} из {totalNodes}</span>
        </div>
        <div className="graph-toolbar-actions">
          <button className="graph-toolbar-button" type="button" aria-pressed={renderer === 'canvas'}
            onClick={() => setRenderer((current) => current === 'svg' ? 'canvas' : 'svg')}>
            Renderer: {renderer === 'svg' ? 'SVG' : 'Canvas'}
          </button>
          <button className="graph-icon-button" type="button" aria-label="Уменьшить масштаб" title="Уменьшить масштаб"
            onClick={() => canvasRef.current?.zoomBy(1 / GRAPH_ZOOM_STEP)}>−</button>
          <button className="graph-icon-button" type="button" aria-label="Увеличить масштаб" title="Увеличить масштаб"
            onClick={() => canvasRef.current?.zoomBy(GRAPH_ZOOM_STEP)}>＋</button>
          <output className="graph-zoom-indicator" aria-label={`Масштаб графа: ${Math.round(zoomScale * 100)}%`}>
            {Math.round(zoomScale * 100)}%
          </output>
          <button className="graph-toolbar-button" type="button" onClick={() => canvasRef.current?.fitToView(visibleGraph.nodes)}>
            По размеру
          </button>
          <button className="graph-toolbar-button" type="button" onClick={() => canvasRef.current?.centerView(visibleGraph.nodes)}>
            Центрировать
          </button>
          <button className="graph-toolbar-button" type="button" onClick={() => canvasRef.current?.resetView()}>
            Сбросить вид
          </button>
          <div className="graph-page-controls" aria-label="Страницы графа">
            <button className="graph-icon-button" type="button" aria-label="Предыдущая страница"
              disabled={offset === 0} onClick={loadPrevious}>‹</button>
            <button className="graph-icon-button" type="button" aria-label="Следующая страница"
              disabled={!page?.hasMore || currentPageState?.edgeStatus !== 'ready'}
              onClick={loadNext}>›</button>
          </div>
        </div>
      </div>

      <section className="graph-search-panel" aria-label="Поиск по графу">
        <div className="graph-search-controls">
          <label className="graph-search-field">
            <span>Поиск по загруженным узлам</span>
            <input
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Название заметки, задачи, проекта или цели"
              aria-label="Поиск узлов по названию"
            />
          </label>
          <div className="graph-search-navigation" aria-label="Навигация по результатам">
            <button className="graph-icon-button" type="button" aria-label="Предыдущий результат"
              disabled={!searchResults.length} onClick={() => moveSearchSelection(-1)}>‹</button>
            <button className="graph-icon-button" type="button" aria-label="Следующий результат"
              disabled={!searchResults.length} onClick={() => moveSearchSelection(1)}>›</button>
          </div>
        </div>
        <div className="graph-search-summary" aria-live="polite">
          {searchQuery.trim()
            ? `Найдено: ${searchResults.length}`
            : 'Поиск выполняется среди уже загруженных узлов.'}
        </div>
        {searchQuery.trim() && (searchResults.length ? (
          <ul className="graph-search-results" aria-label="Результаты поиска">
            {searchResults.map((result) => (
              <li key={result.id}>
                <button type="button" data-testid={`graph-search-result-${result.id}`}
                  className={result.id === selectedNodeId ? 'is-selected' : ''}
                  aria-current={result.id === selectedNodeId ? 'true' : undefined}
                  onClick={() => selectSearchResult(result)}>
                  <strong>{result.title || 'Без названия'}</strong><span>{result.entityLabel}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="graph-search-empty" role="status">Совпадений среди загруженных узлов нет.</p>)}
      </section>

      <section className="graph-type-filter-panel" aria-label="Фильтры типов узлов">
        <div className="graph-type-filter-heading">
          <strong>Типы узлов</strong>
          <span aria-live="polite">Включено типов: {enabledTypeCount} из {NODE_FILTER_ORDER.length}</span>
        </div>
        <div className="graph-type-filter-actions">
          <div className="graph-type-filter-list" role="group" aria-label="Показывать типы узлов">
            {NODE_FILTER_ORDER.map((type) => {
              const style = NODE_STYLES[type]
              const label = type === 'note' ? 'Заметки' : type === 'task' ? 'Задачи'
                : type === 'project' ? 'Проекты' : 'Цели'
              return (
                <button
                  key={type}
                  className="graph-type-filter-chip"
                  type="button"
                  aria-label={`Фильтр: ${label}`}
                  aria-pressed={enabledNodeTypes[type]}
                  data-testid={`graph-filter-${type}`}
                  style={{ '--graph-filter-color': style.color }}
                  onClick={() => setEnabledNodeTypes((current) => ({ ...current, [type]: !current[type] }))}
                >
                  <i aria-hidden="true" />{label}
                </button>
              )
            })}
          </div>
          <button
            className="graph-filter-reset"
            type="button"
            disabled={enabledTypeCount === NODE_FILTER_ORDER.length}
            onClick={() => setEnabledNodeTypes({ ...DEFAULT_NODE_FILTERS })}
          >
            Сбросить фильтры
          </button>
        </div>
      </section>

      <section className="graph-relationship-filter-panel" aria-label="Фильтры типов связей">
        <div className="graph-relationship-filter-heading">
          <strong>Типы связей</strong>
          <span aria-live="polite">Включено типов: {enabledRelationshipTypeSet.size} из {RELATIONSHIP_FILTER_ORDER.length}</span>
        </div>
        <div className="graph-relationship-filter-actions">
          <div className="graph-relationship-filter-list" role="group" aria-label="Показывать типы связей">
            {RELATIONSHIP_FILTER_ORDER.map((type) => {
              const style = EDGE_STYLES[type]
              return (
                <button
                  key={type}
                  className="graph-relationship-filter-chip"
                  type="button"
                  aria-label={`Фильтр связи: ${style.label}`}
                  aria-pressed={enabledRelationshipTypes[type]}
                  data-testid={`graph-relationship-filter-${type}`}
                  style={{ '--graph-filter-color': style.color }}
                  onClick={() => setEnabledRelationshipTypes((current) => ({ ...current, [type]: !current[type] }))}
                >
                  <i aria-hidden="true" />{style.label}
                </button>
              )
            })}
          </div>
          <button
            className="graph-filter-reset"
            type="button"
            disabled={enabledRelationshipTypeSet.size === RELATIONSHIP_FILTER_ORDER.length}
            onClick={() => setEnabledRelationshipTypes({ ...DEFAULT_RELATIONSHIP_FILTERS })}
          >
            Сбросить фильтры связей
          </button>
        </div>
      </section>

      {currentPageState?.nodeStatus === 'loading' && nodes.length > 0 && (
        <p className="graph-limit-notice" role="status">Загружаем следующую страницу узлов…</p>
      )}
      {currentPageState?.edgeStatus === 'loading' && (
        <p className="graph-limit-notice" role="status">
          Загружаем связи… Получено страниц связей: {currentPageState.edgePagesLoaded}
        </p>
      )}
      {currentPageState?.nodeStatus === 'error' && nodes.length > 0 && (
        <div className="graph-limit-notice" role="alert">
          <span>{currentPageState.nodeError}</span>{' '}
          <button className="graph-inspector-retry" type="button" onClick={retry}>Повторить загрузку страницы</button>
        </div>
      )}
      {currentPageState?.edgeStatus === 'error' && (
        <div className="graph-limit-notice" role="alert">
          <span>Не удалось полностью загрузить связи: {currentPageState.edgeError}</span>{' '}
          <button className="graph-inspector-retry" type="button" onClick={retry}>Повторить</button>
        </div>
      )}

      <div className="graph-workspace">
        <div className="graph-canvas-panel">
          <GraphCanvas ref={canvasRef} nodes={visibleGraph.nodes} edges={visibleGraph.edges}
            simulationNodes={nodes} simulationEdges={renderEdges} selectedNodeId={canvasSelectionId}
            renderer={renderer}
            onZoomChange={setZoomScale}
            onSelectNode={selectNode} onNavigateNode={openNode} />
          {!visibleGraph.nodes.length && <p className="graph-filter-empty" role="status">
            Все типы узлов скрыты. Включите хотя бы один фильтр, чтобы показать граф.
          </p>}
          <div className="graph-edge-legend" aria-label="Типы связей">
            {Object.entries(EDGE_STYLES).map(([type, style]) => (
              <span key={type}><i style={{ backgroundColor: style.color }} />{style.label}</span>
            ))}
          </div>
        </div>
        <GraphInspector node={inspectorNode} hiddenByFilters={Boolean(selectedNode && !selectedNodeIsVisible)} onOpen={openNode}
          details={nodeDetails.details} detailState={nodeDetails.status} detailError={nodeDetails.error}
          projectProgress={nodeDetails.projectProgress} relatedNodes={relatedNodes} edges={detailEdges}
          onSelectRelated={selectNode} onRetryDetails={nodeDetails.retry} />
      </div>
      {page?.hasMore && <p className="graph-page-hint">
        Узлы загружаются страницами по {page.limit}; добавление следующей страницы сохранит уже загруженные узлы и связи.
      </p>}
    </section>
  )
}
