import re
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator

EntityType = Literal["note", "project", "task", "goal"]
RelationshipType = Literal["references", "related_to", "depends_on", "blocks"]
GraphEdgeType = Literal["belongs_to", "references", "related_to", "depends_on", "blocks"]
GRAPH_EDGE_QUERY_MAX_NODES = 250
GRAPH_EDGE_QUERY_MAX_LIMIT = 1000
_NODE_KEY_PATTERN = re.compile(r"^(note|project|task|goal):[1-9][0-9]*$")


class GraphEdgeQuery(BaseModel):
    node_ids: list[str] = Field(max_length=GRAPH_EDGE_QUERY_MAX_NODES)
    relationship_types: list[GraphEdgeType] | None = Field(default=None, max_length=5)
    limit: int = Field(default=500, ge=1, le=GRAPH_EDGE_QUERY_MAX_LIMIT)
    cursor: str | None = Field(default=None, max_length=2048)

    @field_validator("node_ids")
    @classmethod
    def validate_node_ids(cls, values: list[str]) -> list[str]:
        if any(not _NODE_KEY_PATTERN.fullmatch(value) for value in values):
            raise ValueError("node_ids must contain type-prefixed positive entity IDs")
        return values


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


class GraphEdgePage(BaseModel):
    edges: list[GraphEdge] = Field(default_factory=list)
    has_more: bool
    next_cursor: str | None = None
    limit: int


class GraphResponse(BaseModel):
    nodes: list[GraphNode]
    edges: list[GraphEdge]
    edges_truncated: bool = False
    total_nodes: int
    has_more: bool
    limit: int
    offset: int
