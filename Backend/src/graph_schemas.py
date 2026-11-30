from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

EntityType = Literal["note", "project", "task", "goal"]
RelationshipType = Literal["references", "related_to", "depends_on", "blocks"]


class GraphRelationshipCreate(BaseModel):
    source_type: EntityType
    source_id: int = Field(gt=0)
    target_type: EntityType
    target_id: int = Field(gt=0)
    relationship_type: RelationshipType


class GraphNode(BaseModel):
    id: str
    type: EntityType
    title: str
    description: str | None = None
    status: str | None = None
    created_at: datetime | None = None
    metadata: dict = Field(default_factory=dict)
    navigation_target: str


class GraphEdge(BaseModel):
    id: str
    source: str
    target: str
    type: str
    directed: bool


class GraphResponse(BaseModel):
    nodes: list[GraphNode]
    edges: list[GraphEdge]
    edges_truncated: bool = False
    total_nodes: int
    has_more: bool
    limit: int
    offset: int
