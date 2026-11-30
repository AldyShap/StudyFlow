import ProjectCard from './ProjectCard'

export default function ProjectsList({ projects, onEdit, onDelete, onStatusChange }) {
  return (
    <div className="projects-grid">
      {projects.map((project) => (
        <ProjectCard
          key={project.id}
          project={project}
          onEdit={onEdit}
          onDelete={onDelete}
          onStatusChange={onStatusChange}
        />
      ))}
    </div>
  )
}
