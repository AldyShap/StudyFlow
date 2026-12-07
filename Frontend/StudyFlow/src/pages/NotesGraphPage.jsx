import { useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import GraphCanvas from '../features/graph/GraphCanvas'
import { EDGE_STYLES } from '../features/graph/graphStyles'
import GraphInspector from '../features/graph/GraphInspector'
import GraphLoadState from '../features/graph/GraphLoadState'
import { useGraphData } from '../features/graph/useGraphData'
import { useGraphNodeDetails } from '../features/graph/useGraphNodeDetails'
import '../features/graph/graph.css'

export default function NotesGraphPage() {
  const navigate = useNavigate()
  const canvasRef = useRef(null)
  const [selectedNodeId, setSelectedNodeId] = useState(null)
  const [selectedNodeData, setSelectedNodeData] = useState(null)
  const {
    page, currentPageState, nodes, renderEdges, totalNodes, offset,
    loadState, loadError, retry, loadNext, loadPrevious,
  } = useGraphData()
  const edges = renderEdges
  const canvasSelectionId = nodes.some((node) => node.id === selectedNodeId) ? selectedNodeId : null
  const selectedNode = nodes.find((node) => node.id === selectedNodeId)
    ?? (selectedNodeData?.id === selectedNodeId ? selectedNodeData : null)
  const nodeDetails = useGraphNodeDetails(selectedNode?.id ?? null, selectedNode?.type)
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

  function openNode(node) {
    if (!node) return
    const [, rawId] = node.id.split(':')
    const destination = node.type === 'note' ? `/notes?note=${rawId}`
      : node.type === 'task' ? `/tasks?edit=${rawId}`
        : node.navigation_target || (node.type === 'project' ? `/projects/${rawId}` : '/goals')
    if (destination) navigate(destination)
  }

  function selectNode(node) {
    setSelectedNodeId(node?.id ?? null)
    setSelectedNodeData(node ?? null)
  }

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
          <button className="graph-icon-button" type="button" aria-label="Уменьшить" title="Уменьшить"
            onClick={() => canvasRef.current?.zoomBy(1 / 1.2)}>−</button>
          <button className="graph-icon-button" type="button" aria-label="Увеличить" title="Увеличить"
            onClick={() => canvasRef.current?.zoomBy(1.2)}>＋</button>
          <button className="graph-toolbar-button" type="button" onClick={() => canvasRef.current?.fitToView()}>По размеру</button>
          <button className="graph-toolbar-button" type="button" onClick={() => canvasRef.current?.resetSimulation()}>Сбросить</button>
          <div className="graph-page-controls" aria-label="Страницы графа">
            <button className="graph-icon-button" type="button" aria-label="Предыдущая страница"
              disabled={offset === 0} onClick={loadPrevious}>‹</button>
            <button className="graph-icon-button" type="button" aria-label="Следующая страница"
              disabled={!page?.hasMore || currentPageState?.edgeStatus !== 'ready'}
              onClick={loadNext}>›</button>
          </div>
        </div>
      </div>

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
          <GraphCanvas ref={canvasRef} nodes={nodes} edges={edges} selectedNodeId={canvasSelectionId}
            onSelectNode={selectNode} onNavigateNode={openNode} />
          <div className="graph-edge-legend" aria-label="Типы связей">
            {Object.entries(EDGE_STYLES).map(([type, style]) => (
              <span key={type}><i style={{ backgroundColor: style.color }} />{style.label}</span>
            ))}
          </div>
        </div>
        <GraphInspector node={selectedNode} onOpen={openNode}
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
