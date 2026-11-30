import TaskCard from './TaskCard'

export default function TasksList({ tasks, pendingStatusId, onEdit, onDelete, onStatusChange }) {
  return (
    <div className="tasks-list">
      {tasks.map((task) => (
        <TaskCard
          key={task.id}
          task={task}
          isUpdatingStatus={pendingStatusId === task.id}
          onEdit={onEdit}
          onDelete={onDelete}
          onStatusChange={onStatusChange}
        />
      ))}
    </div>
  )
}
