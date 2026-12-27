export class ProjectHubUi {
  constructor() {
    this.authView = document.querySelector('#auth-view');
    this.dashboardView = document.querySelector('#dashboard-view');
    this.projectList = document.querySelector('#project-list');
    this.toastElement = document.querySelector('#toast');
  }

  showDashboard(show) {
    this.authView.hidden = show;
    this.dashboardView.hidden = !show;
  }

  showToast(message) {
    this.toastElement.textContent = message;
    this.toastElement.classList.add('visible');
    window.setTimeout(() => { this.toastElement.classList.remove('visible'); }, 3000);
  }

  renderProjects(projects, onOpenProject) {
    this.projectList.replaceChildren();
    if (!projects.length) {
      const empty = document.createElement('p');
      empty.className = 'empty-state';
      empty.textContent = 'No projects yet.';
      this.projectList.append(empty);
      return;
    }
    projects.forEach(project => {
      const card = document.createElement('article');
      card.className = 'card project-card';
      const title = document.createElement('h2');
      title.textContent = project.name;
      const description = document.createElement('p');
      description.textContent = project.description || 'No description';
      card.tabIndex = 0;
      card.setAttribute('role', 'button');
      card.setAttribute('aria-label', `Open project ${project.name}`);
      card.append(title, description);
      card.addEventListener('click', () => onOpenProject?.(project.id));
      card.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') onOpenProject?.(project.id);
      });
      this.projectList.append(card);
    });
  }
}
