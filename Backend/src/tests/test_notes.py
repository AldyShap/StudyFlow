import pytest
from uuid import uuid4
from sqlalchemy import func
from sqlalchemy import select
from models import NodeLinkORM
from models import GraphRelationshipORM, NoteORM


@pytest.mark.asyncio
async def test_note_creation_retries_return_the_same_note(session, auth_client):
    headers = {"Idempotency-Key": str(uuid4())}
    first = await auth_client.post("/notes/", headers=headers, json={"title": "First", "content": "Original"})
    retry = await auth_client.post("/notes/", headers=headers, json={"title": "Changed", "content": "New"})
    assert first.status_code == retry.status_code == 201
    assert first.json()["note"]["id"] == retry.json()["note"]["id"]
    assert retry.json()["note"]["content"] == "Original"
    assert await session.scalar(select(func.count()).select_from(NoteORM)) == 1


@pytest.mark.asyncio
async def test_ambiguous_wikilinks_do_not_create_relationships(session, auth_client):
    for _ in range(2):
        response = await auth_client.post("/notes/", json={"title": "Duplicate", "content": ""})
        assert response.status_code == 201
    source = await auth_client.post("/notes/", json={"title": "Source", "content": "[[Duplicate]]"})
    assert source.status_code == 201
    source_id = source.json()["note"]["id"]
    links = (await session.execute(select(NodeLinkORM).where(NodeLinkORM.source_note_id == source_id))).scalars().all()
    assert not links


@pytest.mark.asyncio
async def test_wikilink_preserves_existing_explicit_relationship(session, auth_client):
    target = await auth_client.post("/notes/", json={"title": "Target", "content": ""})
    source = await auth_client.post("/notes/", json={"title": "Source", "content": ""})
    target_id, source_id = target.json()["note"]["id"], source.json()["note"]["id"]
    relationship = await auth_client.post("/graph/relationships", json={
        "source_type": "note", "source_id": source_id, "target_type": "note",
        "target_id": target_id, "relationship_type": "references",
    })
    assert relationship.status_code == 201
    updated = await auth_client.patch(f"/notes/{source_id}", json={"content": "[[Target]] [[Target]]"})
    assert updated.status_code == 200
    rows = (await session.execute(select(GraphRelationshipORM).where(
        GraphRelationshipORM.source_note_id == source_id, GraphRelationshipORM.target_note_id == target_id,
    ))).scalars().all()
    assert len(rows) == 1 and rows[0].origin == "user"

@pytest.mark.asyncio
async def test_create_note_with_wiki_links(session, auth_client):
    # 1. Создаем первую заметку (цель)
    res_target = await auth_client.post(
        "/notes/",
        json={"title": "Python", "content": "Python programming language basics."}
    )
    assert res_target.status_code == 201
    target_id = res_target.json()["note"]["id"]

    # 2. Создаем вторую заметку (источник), ссылающуюся на [[Python]]
    res_source = await auth_client.post(
        "/notes/",
        json={"title": "Backend", "content": "Building APIs using [[Python]] and FastAPI."}
    )
    assert res_source.status_code == 201
    source_id = res_source.json()["note"]["id"]

    # 3. Проверяем в базе данных, создалась ли связь
    link_result = await session.execute(
        select(NodeLinkORM).where(
            NodeLinkORM.source_note_id == source_id,
            NodeLinkORM.target_note_id == target_id
        )
    )
    link = link_result.scalar_one_or_none()
    assert link is not None


@pytest.mark.asyncio
async def test_patch_note_updates_links(session, auth_client):
    # 1. Создаем две потенциальные цели
    res_fastapi = await auth_client.post("/notes/", json={"title": "FastAPI", "content": "FastAPI framework."})
    res_django = await auth_client.post("/notes/", json={"title": "Django", "content": "Django framework."})
    
    fastapi_id = res_fastapi.json()["note"]["id"]
    django_id = res_django.json()["note"]["id"]

    # 2. Создаем заметку со ссылкой на FastAPI
    res = await auth_client.post(
        "/notes/",
        json={"title": "My Study Plan", "content": "Today I learn [[FastAPI]]."}
    )
    assert res.status_code == 201
    note_id = res.json()["note"]["id"]

    # Проверяем, что связь с FastAPI создалась
    link_check = await session.execute(
        select(NodeLinkORM).where(NodeLinkORM.source_note_id == note_id, NodeLinkORM.target_note_id == fastapi_id)
    )
    assert link_check.scalar_one_or_none() is not None

    # 3. Обновляем контент через PATCH, меняя ссылку на [[Django]]
    patch_res = await auth_client.patch(
        f"/notes/{note_id}",
        json={"content": "Changed my mind, now learning [[Django]]."}
    )
    assert patch_res.status_code == 200

    # 4. Проверяем, что старая связь исчезла, а новая на Django появилась
    old_link = await session.execute(
        select(NodeLinkORM).where(NodeLinkORM.source_note_id == note_id, NodeLinkORM.target_note_id == fastapi_id)
    )
    assert old_link.scalar_one_or_none() is None

    new_link = await session.execute(
        select(NodeLinkORM).where(NodeLinkORM.source_note_id == note_id, NodeLinkORM.target_note_id == django_id)
    )
    assert new_link.scalar_one_or_none() is not None


@pytest.mark.asyncio
async def test_note_deletion_uses_delete_and_graph_route_remains_reachable(auth_client):
    created = await auth_client.post("/notes/", json={"title": "Keep me safe", "content": "A note"})
    assert created.status_code == 201
    note_id = created.json()["note"]["id"]

    assert (await auth_client.get(f"/notes/{note_id}")).status_code == 405
    graph = await auth_client.get("/notes/graph")
    assert graph.status_code == 200
    assert any(node["id"] == str(note_id) for node in graph.json()["nodes"])

    deleted = await auth_client.delete(f"/notes/{note_id}")
    assert deleted.status_code == 200
