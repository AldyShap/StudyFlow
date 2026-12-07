export const INITIAL_GRAPH_VIEW = Object.freeze({ x: 0, y: 0, k: 1 })
export const MIN_GRAPH_ZOOM = 0.1
export const MAX_GRAPH_ZOOM = 2.5
export const GRAPH_VIEW_PADDING = 48
export const GRAPH_ZOOM_STEP = 1.2

export function clampGraphZoom(value) {
  return Math.max(MIN_GRAPH_ZOOM, Math.min(MAX_GRAPH_ZOOM, value))
}
