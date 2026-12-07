from fastapi import APIRouter, HTTPException, Query

from depencies import SessionDep, userDep
from graph_schemas import GraphEdgePage, GraphEdgeQuery, GraphRelationshipCreate, GraphResponse
from graph_service import (create_relationship, delete_relationship, get_edges_for_nodes,
                           get_graph, get_neighbors)

router = APIRouter(prefix="/graph", tags=["Knowledge Graph"])
GRAPH_TYPES = ("note", "project", "task", "goal")
RELATIONSHIP_TYPES = ("belongs_to", "references", "related_to", "depends_on", "blocks")


@router.get("", response_model=GraphResponse)
async def read_graph(
    session: SessionDep,
    user: userDep,
    types: list[str] | None = Query(None),
    relationship_types: list[str] | None = Query(None),
    statuses: list[str] | None = Query(None),
    search: str | None = Query(None, max_length=100),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
):
    if types and any(value not in GRAPH_TYPES for value in types):
        raise HTTPException(status_code=422, detail="Unsupported graph entity type")
    if relationship_types and any(value not in RELATIONSHIP_TYPES for value in relationship_types):
        raise HTTPException(status_code=422, detail="Unsupported relationship type")
    return await get_graph(session, user.id, types, relationship_types, statuses,
                           search.strip() if search else None, limit, offset)


@router.post("/edges/query", response_model=GraphEdgePage)
async def query_graph_edges(body: GraphEdgeQuery, session: SessionDep, user: userDep):
    return await get_edges_for_nodes(session, user.id, body.node_ids,
                                     body.relationship_types, body.limit, body.cursor)


@router.get("/nodes/{entity_type}/{entity_id}")
async def read_node_details(entity_type: str, entity_id: int, session: SessionDep, user: userDep):
    if entity_type not in GRAPH_TYPES:
        raise HTTPException(status_code=422, detail="Unsupported graph entity type")
    graph = await get_neighbors(session, user.id, entity_type, entity_id, depth=1, max_nodes=100)
    center = next(node for node in graph["nodes"] if node["id"] == f"{entity_type}:{entity_id}")
    return {"node": center, "related_nodes": [node for node in graph["nodes"] if node is not center],
            "edges": graph["edges"]}


@router.get("/nodes/{entity_type}/{entity_id}/neighbors")
async def read_neighbors(
    entity_type: str, entity_id: int, session: SessionDep, user: userDep,
    depth: int = Query(1, ge=1, le=3), max_nodes: int = Query(200, ge=1, le=500),
):
    if entity_type not in GRAPH_TYPES:
        raise HTTPException(status_code=422, detail="Unsupported graph entity type")
    return await get_neighbors(session, user.id, entity_type, entity_id, depth, max_nodes)


@router.post("/relationships", status_code=201)
async def add_relationship(body: GraphRelationshipCreate, session: SessionDep, user: userDep):
    relationship = await create_relationship(session, user.id, user.id, body)
    return {"id": relationship.id, "relationship_type": relationship.relationship_type,
            "source": relationship.source_key, "target": relationship.target_key}


@router.delete("/relationships/{relationship_id}", status_code=204)
async def remove_relationship(relationship_id: int, session: SessionDep, user: userDep):
    await delete_relationship(session, user.id, relationship_id)
    return None
