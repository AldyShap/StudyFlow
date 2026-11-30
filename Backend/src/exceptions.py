from fastapi import HTTPException, status

def task_not_found_exception() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail="Task not found"
    )

def task_creation_exception(detail: str = "Could not create task") -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail=detail
    )

def task_update_deadline_in_project_exception(detail: str = "Could not update deadline"):
    return HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail=detail
    )

def project_not_found_exception() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail="Task not found"
    )

def project_creation_exception(detail: str = "Could not create task") -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail=detail
    )

def project_update_exception(detail: str = "Could not update project"):
    return HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=detail
        )


def month_not_found_exception() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail="Task not found"
    )

def month_creation_exception(detail: str = "Could not create task") -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail=detail
    )

def month_update_exception(detail: str = "Could not update project"):
    return HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=detail
        )

def note_creation_exception(detail: str = "Could not create note") -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail=detail
    )