"""fixed bugs and added task activity

Revision ID: f85a87f428b4
Revises: 21299d4161c1
Create Date: 2026-11-05 14:50:49.140771

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = 'f85a87f428b4'
down_revision: Union[str, Sequence[str], None] = '21299d4161c1'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    # Создаем ENUM для действий с задачами (если используется PostgreSQL)
    task_action_enum = postgresql.ENUM('created', 'updated', 'completed', 'deleted', name='task_action_enum')
    task_action_enum.create(op.get_bind(), checkfirst=True)

    # Создаем таблицу истории действий с задачами
    op.create_table(
        'task_activities',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('task_id', sa.Integer(), nullable=False),
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column(
            'action', 
            postgresql.ENUM('created', 'updated', 'completed', 'deleted', name='task_action_enum', create_type=False), 
            nullable=False
        ),
        sa.Column('details', sa.Text(), nullable=True),
        sa.Column('created_at', sa.DateTime(), server_default=sa.text('now()'), nullable=False),
        sa.ForeignKeyConstraint(['task_id'], ['tasks.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id')
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_table('task_activities')
    
    # Удаляем ENUM тип при откате миграции
    task_action_enum = postgresql.ENUM('created', 'updated', 'completed', 'deleted', name='task_action_enum')
    task_action_enum.drop(op.get_bind(), checkfirst=True)