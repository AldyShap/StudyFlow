import importlib.util
from pathlib import Path

import pytest
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from models import GraphRelationshipORM, NoteORM, NodeLinkORM


def _migration_module():
    path = Path(__file__).parents[2] / "alembic" / "versions" / "e2a4c6d8f010_add_typed_graph_relationships.py"
    spec = importlib.util.spec_from_file_location("graph_relationship_migration", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


async def _make_task(client, title):
    response = await client.post("/tasks/", json={"title": title})
    assert response.status_code == 201, response.text
    return response.json()["task"]["id"]


@pytest.mark.asyncio
async def test_graph_has_real_entities_and_only_edges_with_both_page_endpoints(auth_client):
    project = await auth_client.post("/project/", json={"title": "Graph project"})
    assert project.status_code == 201, project.text
    project_id = project.json()["Project"]["id"]
    task_id = await _make_task(auth_client, "Graph task")
    await auth_client.put(f"/tasks/{task_id}", json={"title": "Graph task", "project_id": project_id})
    note = await auth_client.post("/notes/", json={"title": "Graph note", "content": ""})
    goal = await auth_client.post("/month_goal/", json={"title": "Graph goal", "month_period": "2026-11"})
    assert note.status_code == 201
    assert goal.status_code == 200

    response = await auth_client.get("/graph", params={"limit": 2, "offset": 0})
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["total_nodes"] == 4
    assert body["has_more"] is True
    assert len(body["nodes"]) == 2
    node_ids = {node["id"] for node in body["nodes"]}
    assert all(edge["source"] in node_ids and edge["target"] in node_ids for edge in body["edges"])
    rest = (await auth_client.get("/graph", params={"limit": 10, "offset": 2})).json()
    assert {node["type"] for node in rest["nodes"]} == {"project", "task"}
    assert any(edge["type"] == "belongs_to" for edge in rest["edges"])


@pytest.mark.asyncio
async def test_graph_rejects_cross_user_endpoint_and_isolates_reads(auth_client, client):
    own = await auth_client.post("/notes/", json={"title": "Owned note", "content": ""})
    foreign_username = "graph_other_user"
    registered = await client.post("/jwt-auth/register", json={
        "username": foreign_username, "password": "TestPassword123!", "email": f"{foreign_username}@example.com"})
    assert registered.status_code == 200, registered.text
    login = await client.post("/jwt-auth/login", data={"username": foreign_username, "password": "TestPassword123!"})
    foreign_token = login.json()["access_token"]
    foreign = await client.post("/notes/", headers={"Authorization": f"Bearer {foreign_token}"},
                                json={"title": "Private note", "content": ""})
    assert foreign.status_code == 201
    relation = await auth_client.post("/graph/relationships", json={
        "source_type": "note", "source_id": own.json()["note"]["id"],
        "target_type": "note", "target_id": foreign.json()["note"]["id"],
        "relationship_type": "references"})
    assert relation.status_code == 404
    graph = (await auth_client.get("/graph")).json()
    assert all(node["title"] != "Private note" for node in graph["nodes"])


@pytest.mark.asyncio
async def test_database_composite_fk_rejects_cross_user_relationship(session, auth_client, client):
    own = await auth_client.post("/notes/", json={"title": "FK owner", "content": ""})
    other_name = "graph_fk_user"
    await client.post("/jwt-auth/register", json={"username": other_name, "password": "TestPassword123!",
                                                   "email": f"{other_name}@example.com"})
    other_login = await client.post("/jwt-auth/login", data={"username": other_name, "password": "TestPassword123!"})
    other_note = await client.post("/notes/", headers={"Authorization": f"Bearer {other_login.json()['access_token']}"},
                                   json={"title": "FK target", "content": ""})
    owner = await session.scalar(select(NoteORM).where(NoteORM.id == own.json()["note"]["id"]))
    with pytest.raises(IntegrityError):
        session.add(GraphRelationshipORM(user_id=owner.user_id,
            source_note_id=own.json()["note"]["id"], target_note_id=other_note.json()["note"]["id"],
            relationship_type="references", origin="user"))
        await session.commit()
    await session.rollback()


@pytest.mark.asyncio
async def test_duplicate_and_undirected_reverse_relationships_are_rejected(auth_client):
    a = await auth_client.post("/notes/", json={"title": "A", "content": ""})
    b = await auth_client.post("/notes/", json={"title": "B", "content": ""})
    a_id, b_id = a.json()["note"]["id"], b.json()["note"]["id"]
    first = await auth_client.post("/graph/relationships", json={"source_type": "note", "source_id": a_id,
        "target_type": "note", "target_id": b_id, "relationship_type": "references"})
    duplicate = await auth_client.post("/graph/relationships", json={"source_type": "note", "source_id": a_id,
        "target_type": "note", "target_id": b_id, "relationship_type": "references"})
    assert first.status_code == 201 and duplicate.status_code == 409
    undirected = await auth_client.post("/graph/relationships", json={"source_type": "note", "source_id": a_id,
        "target_type": "note", "target_id": b_id, "relationship_type": "related_to"})
    reverse = await auth_client.post("/graph/relationships", json={"source_type": "note", "source_id": b_id,
        "target_type": "note", "target_id": a_id, "relationship_type": "related_to"})
    assert undirected.status_code == 201 and reverse.status_code == 409


@pytest.mark.asyncio
async def test_dependency_cycles_are_rejected_for_depends_and_blocks(auth_client):
    a, b, c = [await _make_task(auth_client, label) for label in ("A", "B", "C")]
    async def create(source, target, rel_type):
        return await auth_client.post("/graph/relationships", json={"source_type": "task", "source_id": source,
            "target_type": "task", "target_id": target, "relationship_type": rel_type})
    assert (await create(a, b, "depends_on")).status_code == 201
    assert (await create(c, b, "blocks")).status_code == 201  # c -> b in dependency direction
    assert (await create(b, c, "depends_on")).status_code == 409
    assert (await create(b, a, "blocks")).status_code == 409  # equivalent to a depends_on b


@pytest.mark.asyncio
async def test_relationships_cascade_when_endpoint_is_deleted(auth_client, session):
    a = await auth_client.post("/notes/", json={"title": "Delete source", "content": ""})
    b = await auth_client.post("/notes/", json={"title": "Keep target", "content": ""})
    link = await auth_client.post("/graph/relationships", json={"source_type": "note", "source_id": a.json()["note"]["id"],
        "target_type": "note", "target_id": b.json()["note"]["id"], "relationship_type": "references"})
    assert link.status_code == 201
    deleted = await auth_client.delete(f"/notes/{a.json()['note']['id']}")
    assert deleted.status_code == 200
    count = await session.scalar(select(func.count()).select_from(GraphRelationshipORM))
    assert count == 0


@pytest.mark.asyncio
async def test_node_link_migration_preserves_direction_and_rollback_identity(session, auth_client):
    source = await auth_client.post("/notes/", json={"title": "Legacy source", "content": ""})
    target = await auth_client.post("/notes/", json={"title": "Legacy target", "content": ""})
    source_id, target_id = source.json()["note"]["id"], target.json()["note"]["id"]
    session.add(NodeLinkORM(source_note_id=source_id, target_note_id=target_id))
    await session.commit()
    migration = _migration_module()
    inserted = await session.run_sync(lambda sync_session: migration.migrate_node_links(sync_session.connection()))
    assert inserted == 1
    migrated = await session.scalar(select(GraphRelationshipORM).where(GraphRelationshipORM.origin == "node_link"))
    assert migrated.source_note_id == source_id and migrated.target_note_id == target_id
    # A distinct API-created relationship is not selected by migration rollback.
    other = await auth_client.post("/notes/", json={"title": "User relation target", "content": ""})
    user_relation = await auth_client.post("/graph/relationships", json={"source_type": "note", "source_id": source_id,
        "target_type": "note", "target_id": other.json()["note"]["id"], "relationship_type": "references"})
    assert user_relation.status_code == 201
    await session.run_sync(lambda sync_session: migration.delete_migrated_node_links(sync_session.connection()))
    rows = (await session.execute(select(GraphRelationshipORM))).scalars().all()
    assert len(rows) == 1 and rows[0].origin == "user"


@pytest.mark.asyncio
async def test_node_link_migration_refuses_cross_user_rows(session, auth_client, client):
    source = await auth_client.post("/notes/", json={"title": "Migration owner", "content": ""})
    other_name = "graph_migration_user"
    await client.post("/jwt-auth/register", json={"username": other_name, "password": "TestPassword123!",
                                                   "email": f"{other_name}@example.com"})
    login = await client.post("/jwt-auth/login", data={"username": other_name, "password": "TestPassword123!"})
    target = await client.post("/notes/", headers={"Authorization": f"Bearer {login.json()['access_token']}"},
                               json={"title": "Other owner", "content": ""})
    session.add(NodeLinkORM(source_note_id=source.json()["note"]["id"], target_note_id=target.json()["note"]["id"]))
    await session.commit()
    migration = _migration_module()
    with pytest.raises(RuntimeError, match="cross-user link"):
        await session.run_sync(lambda sync_session: migration.migrate_node_links(sync_session.connection()))


@pytest.mark.asyncio
async def test_local_graph_depth_and_node_cap_are_enforced(auth_client):
    first, second, third = [await _make_task(auth_client, label) for label in ("Local A", "Local B", "Local C")]
    for source, target in ((first, second), (second, third)):
        response = await auth_client.post("/graph/relationships", json={"source_type": "task", "source_id": source,
            "target_type": "task", "target_id": target, "relationship_type": "depends_on"})
        assert response.status_code == 201
    local = await auth_client.get(f"/graph/nodes/task/{first}/neighbors", params={"depth": 3, "max_nodes": 2})
    assert local.status_code == 200
    assert len(local.json()["nodes"]) == 2
    assert local.json()["center"] == f"task:{first}"


@pytest.mark.asyncio
async def test_parallel_dependency_writes_are_serialized_on_postgresql(auth_client, session):
    if session.bind.dialect.name != "postgresql":
        pytest.skip("Concurrency serialization requires PostgreSQL advisory transaction locks")
    a, b = [await _make_task(auth_client, label) for label in ("Parallel A", "Parallel B")]
    import asyncio
    responses = await asyncio.gather(
        auth_client.post("/graph/relationships", json={"source_type": "task", "source_id": a,
            "target_type": "task", "target_id": b, "relationship_type": "depends_on"}),
        auth_client.post("/graph/relationships", json={"source_type": "task", "source_id": b,
            "target_type": "task", "target_id": a, "relationship_type": "depends_on"}),
    )
    assert sorted(response.status_code for response in responses) == [201, 409]
