from collections import defaultdict

from fastapi import HTTPException
from sqlalchemy import func, literal, or_, select, union_all
from sqlalchemy.exc import IntegrityError

from models import GraphRelationshipORM, MonthGoalORM, NoteORM, ProjectORM, TaskORM

ENTITY_MODELS = {
    "note": NoteORM,
    "project": ProjectORM,
    "task": TaskORM,
    "goal": MonthGoalORM,
}
TYPE_ORDER = {"note": 0, "project": 1, "task": 2, "goal": 3}
MAX_RESPONSE_EDGES = 5000
MAX_LOCAL_EDGES = 2000


def entity_key(entity_type: str, entity_id: int) -> str:
    return f"{entity_type}:{entity_id}"


def _endpoint_values(side: str, entity_type: str, entity_id: int) -> dict:
    return {f"{side}_{kind}_id": entity_id if kind == entity_type else None
            for kind in ENTITY_MODELS}


def _node(entity_type: str, item) -> dict:
    result = {
        "id": entity_key(entity_type, item.id), "type": entity_type,
        "title": item.title,
        "description": (item.content[:500] if entity_type == "note" and item.content else
                        getattr(item, "description", None)),
        "status": getattr(item, "status", None), "created_at": getattr(item, "created_at", None),
        "metadata": {},
    }
    if entity_type == "task":
        result["metadata"] = {"project_id": item.project_id, "deadline": item.deadline,
                              "priority": getattr(item, "priority", None)}
        result["navigation_target"] = "/tasks"
    elif entity_type == "project":
        result["metadata"] = {"deadline": item.deadline, "start_date": item.start_date}
        result["navigation_target"] = f"/projects/{item.id}"
    elif entity_type == "goal":
        result["metadata"] = {"progress": item.progress, "month_period": item.month_period.strftime("%Y-%m")}
        result["navigation_target"] = "/goals"
    else:
        result["metadata"] = {"updated_at": item.updated_at}
        result["navigation_target"] = "/notes"
    return result


async def _get_entity(session, user_id: int, entity_type: str, entity_id: int):
    model = ENTITY_MODELS[entity_type]
    item = await session.scalar(select(model).where(model.id == entity_id, model.user_id == user_id))
    if item is None:
        raise HTTPException(status_code=404, detail="Graph entity not found")
    return item


async def _lock_dependency_graph(session, user_id: int):
    # A per-user transaction lock makes cycle checks serializable among API
    # writers without blocking unrelated users' graph edits.
    if session.bind.dialect.name == "postgresql":
        await session.execute(select(func.pg_advisory_xact_lock(781204, user_id)))


async def _assert_acyclic(session, user_id: int, dependent: int, prerequisite: int):
    rows = (await session.execute(select(GraphRelationshipORM).where(
        GraphRelationshipORM.user_id == user_id,
        GraphRelationshipORM.relationship_type.in_(["depends_on", "blocks"]),
    ))).scalars().all()
    adjacency = defaultdict(set)
    for row in rows:
        if row.relationship_type == "depends_on":
            child, parent = row.source_task_id, row.target_task_id
        else:
            child, parent = row.target_task_id, row.source_task_id
        adjacency[child].add(parent)
    # A new dependent -> prerequisite edge closes a cycle iff prerequisite
    # already reaches dependent in the dependency direction.
    pending, seen = [prerequisite], set()
    while pending:
        current = pending.pop()
        if current == dependent:
            raise HTTPException(status_code=409, detail="Dependency would create a cycle")
        if current not in seen:
            seen.add(current)
            pending.extend(adjacency[current] - seen)


async def create_relationship(session, user_id: int, creator_id: int, data):
    source_type, source_id = data.source_type, data.source_id
    target_type, target_id = data.target_type, data.target_id
    rel_type = data.relationship_type
    if source_type == target_type and source_id == target_id:
        raise HTTPException(status_code=422, detail="Self relationships are not supported")
    if rel_type in ("depends_on", "blocks") and (source_type != "task" or target_type != "task"):
        raise HTTPException(status_code=422, detail="Dependencies can only connect tasks")
    await _get_entity(session, user_id, source_type, source_id)
    await _get_entity(session, user_id, target_type, target_id)
    if rel_type == "related_to":
        left, right = sorted((entity_key(source_type, source_id), entity_key(target_type, target_id)))
        source_type, source_id = left.split(":")[0], int(left.split(":")[1])
        target_type, target_id = right.split(":")[0], int(right.split(":")[1])

    if rel_type in ("depends_on", "blocks"):
        await _lock_dependency_graph(session, user_id)
        dependent, prerequisite = ((source_id, target_id) if rel_type == "depends_on"
                                   else (target_id, source_id))
        await _assert_acyclic(session, user_id, dependent, prerequisite)
        # blocks(A, B) and depends_on(B, A) are the same logical dependency.
        inverse_type = "blocks" if rel_type == "depends_on" else "depends_on"
        inverse = (await session.execute(select(GraphRelationshipORM.id).where(
            GraphRelationshipORM.user_id == user_id,
            GraphRelationshipORM.relationship_type == inverse_type,
            GraphRelationshipORM.source_task_id == target_id,
            GraphRelationshipORM.target_task_id == source_id,
        ))).first()
        if inverse:
            raise HTTPException(status_code=409, detail="Equivalent dependency already exists")

    values = {**_endpoint_values("source", source_type, source_id),
              **_endpoint_values("target", target_type, target_id)}
    relationship = GraphRelationshipORM(
        user_id=user_id, created_by=creator_id, relationship_type=rel_type,
        origin="user", **values,
    )
    session.add(relationship)
    try:
        await session.commit()
    except IntegrityError as error:
        await session.rollback()
        raise HTTPException(status_code=409, detail="Duplicate or invalid relationship") from error
    await session.refresh(relationship)
    return relationship


async def delete_relationship(session, user_id: int, relationship_id: int):
    row = await session.scalar(select(GraphRelationshipORM).where(
        GraphRelationshipORM.id == relationship_id,
        GraphRelationshipORM.user_id == user_id,
    ))
    if row is None:
        raise HTTPException(status_code=404, detail="Graph relationship not found")
    if row.origin in ("node_link", "note_content"):
        # Content links remain owned by their source note and are managed by
        # note editing/deletion, not by the explicit relationship endpoint.
        raise HTTPException(status_code=409, detail="Note content links cannot be deleted here")
    await session.delete(row)
    await session.commit()


def _node_query(model, entity_type, user_id, search, statuses):
    stmt = select(model.id.label("entity_id"), model.title.label("title"),
                  model.created_at.label("created_at"), literal(entity_type).label("entity_type"))
    stmt = stmt.where(model.user_id == user_id)
    if search:
        stmt = stmt.where(model.title.ilike(f"%{search}%"))
    if statuses and hasattr(model, "status"):
        stmt = stmt.where(model.status.in_(statuses))
    return stmt


async def get_graph(session, user_id: int, types, relationship_types, statuses, search, limit, offset):
    chosen = list(dict.fromkeys(types or list(ENTITY_MODELS)))
    queries = [_node_query(ENTITY_MODELS[kind], kind, user_id, search, statuses) for kind in chosen]
    combined = union_all(*queries).subquery()
    total = await session.scalar(select(func.count()).select_from(combined)) or 0
    page = (await session.execute(select(combined).order_by(combined.c.entity_type, combined.c.entity_id)
                                  .limit(limit).offset(offset))).all()
    node_ids = defaultdict(list)
    nodes = []
    for row in page:
        node_ids[row.entity_type].append(row.entity_id)
    for kind, ids in node_ids.items():
        model = ENTITY_MODELS[kind]
        items = (await session.execute(select(model).where(model.user_id == user_id, model.id.in_(ids)))).scalars().all()
        nodes.extend(_node(kind, item) for item in items)
    nodes.sort(key=lambda n: (TYPE_ORDER[n["type"]], int(n["id"].split(":")[1])))
    included = {node["id"] for node in nodes}
    keys = list(included)
    edges = []
    edges_truncated = False
    if keys:
        stmt = select(GraphRelationshipORM).where(
            GraphRelationshipORM.user_id == user_id,
            GraphRelationshipORM.source_key.in_(keys),
            GraphRelationshipORM.target_key.in_(keys),
        )
        if relationship_types:
            stmt = stmt.where(GraphRelationshipORM.relationship_type.in_(relationship_types))
        relation_rows = (await session.execute(stmt.order_by(GraphRelationshipORM.id).limit(MAX_RESPONSE_EDGES + 1))).scalars().all()
        edges_truncated = len(relation_rows) > MAX_RESPONSE_EDGES
        for rel in relation_rows[:MAX_RESPONSE_EDGES]:
            edges.append({"id": str(rel.id), "source": rel.source_key, "target": rel.target_key,
                          "type": rel.relationship_type,
                          "directed": rel.relationship_type != "related_to"})
        if not relationship_types or "belongs_to" in relationship_types:
            tasks = (await session.execute(select(TaskORM).where(
                TaskORM.user_id == user_id, TaskORM.project_id.is_not(None),
                TaskORM.id.in_(node_ids.get("task", [])) if node_ids.get("task") else False,
            ))).scalars().all()
            for task in tasks:
                source, target = entity_key("task", task.id), entity_key("project", task.project_id)
                if source in included and target in included:
                    edges.append({"id": f"belongs_to:{task.id}:{task.project_id}", "source": source,
                                  "target": target, "type": "belongs_to", "directed": True})
    return {"nodes": nodes, "edges": edges, "edges_truncated": edges_truncated, "total_nodes": total,
            "has_more": offset + len(nodes) < total, "limit": limit, "offset": offset}


async def get_neighbors(session, user_id: int, entity_type: str, entity_id: int, depth: int, max_nodes: int):
    center = await _get_entity(session, user_id, entity_type, entity_id)
    center_key = entity_key(entity_type, center.id)
    found = {center_key: (entity_type, center)}
    frontier = set(found)
    edge_rows = {}
    edges_truncated = False
    for _ in range(depth):
        if not frontier or len(found) >= max_nodes:
            break
        relationships = (await session.execute(select(GraphRelationshipORM).where(
            GraphRelationshipORM.user_id == user_id,
            or_(GraphRelationshipORM.source_key.in_(frontier), GraphRelationshipORM.target_key.in_(frontier)),
        ).order_by(GraphRelationshipORM.id).limit(MAX_LOCAL_EDGES + 1))).scalars().all()
        if len(relationships) > MAX_LOCAL_EDGES:
            edges_truncated = True
            relationships = relationships[:MAX_LOCAL_EDGES]
        next_frontier = set()
        candidates = set()
        for rel in relationships:
            edge_rows[str(rel.id)] = {"id": str(rel.id), "source": rel.source_key, "target": rel.target_key,
                                     "type": rel.relationship_type,
                                     "directed": rel.relationship_type != "related_to"}
            for key in (rel.source_key, rel.target_key):
                if key not in found:
                    candidates.add(key)
        remaining = max_nodes - len(found)
        ordered_candidates = sorted(candidates, key=lambda key: (TYPE_ORDER[key.split(":", 1)[0]], int(key.split(":", 1)[1])))[:remaining]
        candidates_by_type = defaultdict(list)
        for key in ordered_candidates:
            kind, raw_id = key.split(":", 1)
            candidates_by_type[kind].append(int(raw_id))
        for kind, ids in candidates_by_type.items():
            objects = (await session.execute(select(ENTITY_MODELS[kind]).where(
                ENTITY_MODELS[kind].user_id == user_id, ENTITY_MODELS[kind].id.in_(ids)))).scalars().all()
            by_id = {obj.id: obj for obj in objects}
            for neighbor_id in ids:
                obj = by_id.get(neighbor_id)
                if obj is not None:
                    key = entity_key(kind, neighbor_id)
                    found[key] = (kind, obj)
                    next_frontier.add(key)
        # Derived Task -> Project edges are queried only for owned tasks.
        task_ids = [int(key.split(":")[1]) for key in frontier if key.startswith("task:")]
        if task_ids:
            tasks = (await session.execute(select(TaskORM).where(TaskORM.user_id == user_id,
                                                                 TaskORM.id.in_(task_ids),
                                                                 TaskORM.project_id.is_not(None)))).scalars().all()
            project_ids = {task.project_id for task in tasks}
            projects = (await session.execute(select(ProjectORM).where(ProjectORM.user_id == user_id,
                                                                        ProjectORM.id.in_(project_ids)))).scalars().all() if project_ids else []
            projects_by_id = {project.id: project for project in projects}
            existing_project_keys = {key for key in found if key.startswith("project:")}
            for task in tasks:
                project = projects_by_id.get(task.project_id)
                project_key = entity_key("project", task.project_id)
                if project is None or (project_key not in existing_project_keys and len(found) >= max_nodes):
                    continue
                task_key = entity_key("task", task.id)
                found.setdefault(task_key, ("task", task))
                if project_key not in found and len(found) < max_nodes:
                    found[project_key] = ("project", project)
                    existing_project_keys.add(project_key)
                    next_frontier.add(project_key)
                edge_rows[f"belongs_to:{task.id}:{project.id}"] = {
                    "id": f"belongs_to:{task.id}:{project.id}", "source": task_key,
                    "target": project_key, "type": "belongs_to", "directed": True}
        frontier = next_frontier
    nodes = [_node(kind, obj) for kind, obj in found.values()]
    nodes.sort(key=lambda n: (TYPE_ORDER[n["type"]], int(n["id"].split(":")[1])))
    included = {n["id"] for n in nodes}
    edges = [edge for edge in edge_rows.values() if edge["source"] in included and edge["target"] in included]
    return {"center": center_key, "nodes": nodes, "edges": edges,
            "edges_truncated": edges_truncated, "depth": depth, "max_nodes": max_nodes}
