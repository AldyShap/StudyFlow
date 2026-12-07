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


async def _create_note(client, title):
    response = await client.post("/notes/", json={"title": title, "content": ""})
    assert response.status_code == 201, response.text
    return response.json()["note"]["id"]


async def _create_note_edge(client, source_id, target_id, relationship_type="references"):
    return await client.post("/graph/relationships", json={
        "source_type": "note", "source_id": source_id,
        "target_type": "note", "target_id": target_id,
        "relationship_type": relationship_type,
    })


@pytest.mark.asyncio
async def test_edge_query_returns_cross_page_edges_with_unloaded_endpoint(auth_client):
    source_id, target_id = await _create_note(auth_client, "Page one"), await _create_note(auth_client, "Page two")
    relation = await _create_note_edge(auth_client, source_id, target_id)
    assert relation.status_code == 201

    response = await auth_client.post("/graph/edges/query", json={"node_ids": [f"note:{source_id}"]})
    assert response.status_code == 200, response.text
    assert response.json()["edges"] == [{
        "id": str(relation.json()["id"]), "source": f"note:{source_id}",
        "target": f"note:{target_id}", "type": "references", "directed": True,
    }]


@pytest.mark.asyncio
async def test_edge_query_derives_belongs_to_for_task_or_project_batch(auth_client):
    project = await auth_client.post("/project/", json={"title": "Belongs project"})
    project_id = project.json()["Project"]["id"]
    task_id = await _make_task(auth_client, "Belongs task")
    updated = await auth_client.put(f"/tasks/{task_id}", json={"title": "Belongs task", "project_id": project_id})
    assert updated.status_code == 200, updated.text

    # Querying just the project must still return the task endpoint from another page.
    response = await auth_client.post("/graph/edges/query", json={"node_ids": [f"project:{project_id}"]})
    assert response.status_code == 200, response.text
    assert response.json()["edges"] == [{
        "id": f"belongs_to:{task_id}:{project_id}", "source": f"task:{task_id}",
        "target": f"project:{project_id}", "type": "belongs_to", "directed": True,
    }]


@pytest.mark.asyncio
async def test_edge_query_is_user_scoped_even_for_foreign_node_keys(auth_client, client):
    own_id = await _create_note(auth_client, "Private source")
    own_authorization = auth_client.headers["Authorization"]
    username = "edge_query_foreign_user"
    registered = await client.post("/jwt-auth/register", json={
        "username": username, "password": "TestPassword123!", "email": f"{username}@example.com"})
    assert registered.status_code == 200
    login = await client.post("/jwt-auth/login", data={"username": username, "password": "TestPassword123!"})
    client.headers["Authorization"] = f"Bearer {login.json()['access_token']}"
    foreign_id = await _create_note(client, "Foreign target")
    other_foreign_id = await _create_note(client, "Foreign second target")
    relation = await _create_note_edge(client, foreign_id, other_foreign_id)
    assert relation.status_code == 201
    auth_client.headers["Authorization"] = own_authorization

    own_view = await auth_client.post("/graph/edges/query", json={"node_ids": [f"note:{foreign_id}"]})
    assert own_view.status_code == 200, own_view.text
    assert own_view.json()["edges"] == []
    own_edges = await auth_client.post("/graph/edges/query", json={"node_ids": [f"note:{own_id}"]})
    assert own_edges.json()["edges"] == []


@pytest.mark.asyncio
async def test_edge_query_validates_ids_types_and_empty_input(auth_client):
    malformed = await auth_client.post("/graph/edges/query", json={"node_ids": ["note:0"]})
    invalid_type = await auth_client.post("/graph/edges/query", json={
        "node_ids": ["note:1"], "relationship_types": ["invented"]})
    too_many = await auth_client.post("/graph/edges/query", json={
        "node_ids": [f"note:{index + 1}" for index in range(251)]})
    too_large_limit = await auth_client.post("/graph/edges/query", json={"node_ids": ["note:1"], "limit": 1001})
    empty = await auth_client.post("/graph/edges/query", json={"node_ids": []})
    assert malformed.status_code == 422
    assert invalid_type.status_code == 422
    assert too_many.status_code == 422
    assert too_large_limit.status_code == 422
    assert empty.status_code == 200
    assert empty.json() == {"edges": [], "has_more": False, "next_cursor": None, "limit": 500}


@pytest.mark.asyncio
async def test_edge_query_keyset_pagination_is_stable_and_cursor_is_bound(auth_client):
    source_id = await _create_note(auth_client, "Cursor source")
    targets = [await _create_note(auth_client, f"Cursor target {index}") for index in range(3)]
    for target_id in targets:
        assert (await _create_note_edge(auth_client, source_id, target_id)).status_code == 201

    first = await auth_client.post("/graph/edges/query", json={"node_ids": [f"note:{source_id}"], "limit": 1})
    assert first.status_code == 200, first.text
    first_page = first.json()
    assert len(first_page["edges"]) == 1 and first_page["has_more"] is True
    cursor = first_page["next_cursor"]
    second_body = {"node_ids": [f"note:{source_id}"], "limit": 1, "cursor": cursor}
    second = await auth_client.post("/graph/edges/query", json=second_body)
    second_repeat = await auth_client.post("/graph/edges/query", json=second_body)
    assert second.status_code == 200 and second.json() == second_repeat.json()
    assert second.json()["edges"][0]["id"] != first_page["edges"][0]["id"]
    mismatched = await auth_client.post("/graph/edges/query", json={
        "node_ids": [f"note:{targets[0]}"], "limit": 1, "cursor": cursor})
    assert mismatched.status_code == 422

    all_pages = [first_page]
    while all_pages[-1]["has_more"]:
        all_pages.append((await auth_client.post("/graph/edges/query", json={
            "node_ids": [f"note:{source_id}"], "limit": 1,
            "cursor": all_pages[-1]["next_cursor"],
        })).json())
    edge_ids = [edge["id"] for page in all_pages for edge in page["edges"]]
    assert len(edge_ids) == 3 and len(set(edge_ids)) == 3


@pytest.mark.asyncio
async def test_edge_query_deduplicates_input_and_hides_missing_or_deleted_endpoints(auth_client):
    source_id, target_id = await _create_note(auth_client, "Dedup source"), await _create_note(auth_client, "Dedup target")
    relation = await _create_note_edge(auth_client, source_id, target_id)
    assert relation.status_code == 201
    duplicate_keys = await auth_client.post("/graph/edges/query", json={
        "node_ids": [f"note:{source_id}", f"note:{source_id}"]})
    assert len(duplicate_keys.json()["edges"]) == 1

    missing = await auth_client.post("/graph/edges/query", json={"node_ids": ["note:999999999"]})
    assert missing.status_code == 200 and missing.json()["edges"] == []
    deleted = await auth_client.delete(f"/notes/{target_id}")
    assert deleted.status_code == 200, deleted.text
    after_delete = await auth_client.post("/graph/edges/query", json={"node_ids": [f"note:{source_id}"]})
    assert after_delete.status_code == 200 and after_delete.json()["edges"] == []
