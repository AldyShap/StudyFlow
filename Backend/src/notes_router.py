from fastapi import APIRouter, status, Query, Path, HTTPException, Header
from depencies import userDep, SessionDep

from sqlalchemy import select, and_, delete, update, func
from sqlalchemy.exc import IntegrityError
from uuid import UUID
from models import GraphRelationshipORM, NoteORM, NodeLinkORM
from schemas import NoteCreate, NoteUpdate

import re


async def sync_note_links(session, note_id: int, content: str, user_id: int):
    # 1. Очищаем старые связи для этой заметки
    await session.execute(
        delete(NodeLinkORM).where(NodeLinkORM.source_note_id == note_id)
    )
    # Keep the graph projection synchronized with the legacy note-link table.
    await session.execute(
        delete(GraphRelationshipORM).where(
            GraphRelationshipORM.user_id == user_id,
            GraphRelationshipORM.source_note_id == note_id,
            GraphRelationshipORM.relationship_type == "references",
            GraphRelationshipORM.origin.in_(["node_link", "note_content"]),
        )
    )

    # 2. Парсим уникальные ссылки из текста
    all_links = set(re.findall(r'\[\[(.*?)\]\]', content or ""))

    if not all_links:
        return

    # 3. Ищем целевые заметки и создаем связи
    for link_title in all_links:
        linked_note_stmt = select(NoteORM).where(
            and_(
                NoteORM.title == link_title,
                NoteORM.user_id == user_id
            )
        )
        matches = (await session.execute(linked_note_stmt.order_by(NoteORM.id).limit(2))).scalars().all()
        # Titles are not unique. An ambiguous link cannot identify a target safely.
        linked_note = matches[0] if len(matches) == 1 else None

        if linked_note and linked_note.id != note_id:
            node_link = NodeLinkORM(
                source_note_id=note_id,
                target_note_id=linked_note.id
            )
            session.add(node_link)
            existing = await session.scalar(select(GraphRelationshipORM.id).where(
                GraphRelationshipORM.user_id == user_id,
                GraphRelationshipORM.source_note_id == note_id,
                GraphRelationshipORM.target_note_id == linked_note.id,
                GraphRelationshipORM.relationship_type == "references",
            ))
            if existing is not None:
                continue
            session.add(GraphRelationshipORM(
                user_id=user_id,
                source_note_id=note_id,
                target_note_id=linked_note.id,
                relationship_type="references",
                origin="note_content",
            ))


router = APIRouter(prefix="/notes", tags=["Notes"])


@router.post("/", status_code=status.HTTP_201_CREATED)
async def create_note(
    user: userDep,
    session: SessionDep,
    note: NoteCreate,
    creation_key: UUID | None = Header(default=None, alias="Idempotency-Key"),
):
    user_id = user.id

    async def existing_note():
        if creation_key is None:
            return None
        return await session.scalar(select(NoteORM).where(
            NoteORM.user_id == user_id, NoteORM.creation_key == creation_key,
        ))

    existing = await existing_note()
    if existing is not None:
        return {"message": "Note and node link created successfully!", "note": existing}

    new_note = NoteORM(
        title=note.title,
        content=note.content,
        user_id=user_id,
        creation_key=creation_key,
    )

    session.add(new_note)
    try:
        await session.flush()
    except IntegrityError:
        await session.rollback()
        existing = await existing_note()
        if existing is None:
            raise
        return {"message": "Note and node link created successfully!", "note": existing}

    # Используем универсальную функцию синхронизации
    await sync_note_links(session, new_note.id, new_note.content, user_id)
    await session.commit()

    return {
        "message": "Note and node link created successfully!",
        "note": new_note
    }


@router.patch("/{id}")
async def patch_note(
    user: userDep,
    session: SessionDep,
    note_update: NoteUpdate,
    id: int = Path(..., description="The ID of the note to update")
):
    update_data = note_update.model_dump(exclude_unset=True)

    if not update_data:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No fields provided for update"
        )

    stmt = (
        update(NoteORM)
        .where(and_(NoteORM.id == id, NoteORM.user_id == user.id))
        .values(**update_data, updated_at=func.now())
    )
    result = await session.execute(stmt)

    if result.rowcount == 0:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Note not found"
        )

    if "content" in update_data and update_data["content"] is not None:
        await sync_note_links(session, id, update_data["content"], user.id)

    await session.commit()

    return {
        "message": "Note updated successfully",
        "note_id": id
    }


@router.get("/")
async def get_connected_notes(
    session: SessionDep,
    user: userDep
):
    stmt = (
        select(NoteORM)
        .where(NoteORM.user_id == user.id)
    )
    matching_notes = await session.execute(stmt)
    notes = matching_notes.scalars().all()

    return {
        "matched_notes": notes
    }

@router.delete("/{id}")
async def delete_note(
    session: SessionDep,
    user: userDep,
    id: int = Path(..., description="The ID of the note to delete"),
):
    stmt = (
        delete(NoteORM)
        .where(and_(NoteORM.id == id, NoteORM.user_id == user.id))
    )
    result = await session.execute(stmt)
    await session.commit()

    if result.rowcount == 0:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Note not found"
        )

    return {
        "message": "Note deleted successfully",
        "note_id": id
    }

@router.get("/graph")
async def get_notes_graph(
    session: SessionDep,
    user: userDep
):
    # 1. Получаем все заметки текущего пользователя
    notes_stmt = select(NoteORM).where(NoteORM.user_id == user.id)
    notes_result = await session.execute(notes_stmt)
    notes = notes_result.scalars().all()

    # Если заметок нет, возвращаем пустой граф
    if not notes:
        return {"nodes": [], "edges": []}

    note_ids = [note.id for note in notes]

    # 2. Получаем все связи (edges), где исходная заметка принадлежит пользователю
    links_stmt = (
        select(NodeLinkORM)
        .join(NoteORM, NodeLinkORM.source_note_id == NoteORM.id)
        .where(NoteORM.user_id == user.id)
    )
    links_result = await session.execute(links_stmt)
    links = links_result.scalars().all()

    # 3. Форматируем в привычную для фронтенда структуру графа
    nodes = [
        {
            "id": str(note.id),  # React-библиотеки любят строковые ID
            "label": note.title,
            "created_at": note.created_at,
            "updated_at": note.updated_at
        }
        for note in notes
    ]

    edges = [
        {
            "source": str(link.source_note_id),
            "target": str(link.target_note_id)
        }
        for link in links
    ]

    return {
        "nodes": nodes,
        "edges": edges
    }
