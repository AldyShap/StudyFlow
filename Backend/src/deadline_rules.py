from datetime import datetime

from exceptions import project_update_exception, task_update_deadline_in_project_exception


def ensure_task_deadline_within_project(
    task_deadline: datetime | None,
    project_deadline: datetime | None,
) -> None:
    if task_deadline is not None and (
        project_deadline is None or task_deadline > project_deadline
    ):
        raise task_update_deadline_in_project_exception(
            "Срок задачи не может быть позже срока проекта. "
            "Установите срок проекта или выберите более ранний срок задачи."
        )


def ensure_project_deadline_covers_tasks(
    project_deadline: datetime | None,
    latest_task_deadline: datetime | None,
) -> None:
    if latest_task_deadline is not None and (
        project_deadline is None or project_deadline < latest_task_deadline
    ):
        raise project_update_exception(
            "Срок проекта должен быть не раньше срока самой поздней задачи "
            f"({latest_task_deadline:%d.%m.%Y %H:%M})."
        )
