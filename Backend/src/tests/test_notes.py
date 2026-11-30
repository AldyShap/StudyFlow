import pytest
from sqlalchemy import select
from models import NodeLinkORM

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
