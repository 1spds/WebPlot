export interface UtilityPropsMap {
  settings: { category?: 'general' | 'canvas' | 'shortcuts' };
  help: { topic?: 'csv-import' | 'curve-fitting' | 'latex' };
  profile: { view?: 'account' | 'sync' };
}
export type UtilityKind = keyof UtilityPropsMap;
export type ProjectTab = { id: string; kind: 'project'; title: string; closable: boolean; projectId: string; isDirty: boolean };
export type UtilityTab = { id: string; kind: 'utility'; utility: UtilityKind; title: string; closable: true; props: UtilityPropsMap[UtilityKind] };
export type WorkspaceTab = ProjectTab | UtilityTab;
export interface WorkspacePreferences { inspectorCollapsed: boolean; toolbarCollapsed: boolean; panelWidth: number }
const TITLES: Record<UtilityKind, string> = { settings: 'Settings', help: 'Help', profile: 'Profile' };

/** UI-only state. This store is intentionally independent of ProjectStore history. */
export class WorkspaceStore {
  private tabs: WorkspaceTab[] = [{ id: 'project-main', kind: 'project', projectId: 'project-main', title: 'Demo Project', isDirty: false, closable: false }];
  private activeId: string | null = 'project-main';
  private activeProjectId = 'project-main';
  private listeners = new Set<() => void>();
  private preferences: WorkspacePreferences = { inspectorCollapsed: false, toolbarCollapsed: false, panelWidth: 275 };

  constructor() {
    try {
      const raw = localStorage.getItem('webplot.workspace.preferences');
      if (raw) this.preferences = { ...this.preferences, ...JSON.parse(raw) };
    } catch { /* Keep defaults when storage is unavailable or invalid. */ }
  }
  subscribe(listener: () => void): () => void { this.listeners.add(listener); return () => this.listeners.delete(listener); }
  private emit(): void { this.listeners.forEach((listener) => listener()); }
  getTabs(): WorkspaceTab[] { return this.tabs; }
  getActiveProjectId(): string { return this.activeProjectId; }
  getActiveTab(): WorkspaceTab | undefined { return this.tabs.find((tab) => tab.id === this.activeId); }
  getPreferences(): WorkspacePreferences { return { ...this.preferences }; }
  openUtility<K extends UtilityKind>(utility: K, props: UtilityPropsMap[K] = {} as UtilityPropsMap[K]): void {
    const existing = this.tabs.find((tab) => tab.kind === 'utility' && tab.utility === utility);
    if (existing?.kind === 'utility') { existing.props = { ...existing.props, ...props }; this.activeId = existing.id; }
    else { const tab: UtilityTab = { id: `utility-${utility}`, kind: 'utility', utility, title: TITLES[utility], props, closable: true }; this.tabs.push(tab); this.activeId = tab.id; }
    this.emit();
  }
  closeUtility(id: string): void { this.tabs = this.tabs.filter((tab) => tab.id !== id); if (this.activeId === id) this.activeId = this.activeProjectId; this.emit(); }
  focusProject(): void { if (this.activeId !== this.activeProjectId) { this.activeId = this.activeProjectId; this.emit(); } }
  addProject(projectId: string, title: string): void { this.tabs.push({ id: projectId, kind: 'project', projectId, title, closable: true, isDirty: false }); this.emit(); }
  activateProject(projectId: string): void {
    const project = this.tabs.find((tab): tab is ProjectTab => tab.kind === 'project' && tab.projectId === projectId);
    if (!project) return;
    this.activeProjectId = projectId; this.activeId = projectId; this.emit();
  }
  closeProject(projectId: string): void {
    const project = this.tabs.find((tab): tab is ProjectTab => tab.kind === 'project' && tab.projectId === projectId);
    if (!project?.closable) return;
    this.tabs = this.tabs.filter((tab) => tab.id !== projectId);
    if (this.activeProjectId === projectId) {
      const next = this.tabs.find((tab): tab is ProjectTab => tab.kind === 'project');
      if (next) { this.activeProjectId = next.projectId; this.activeId = next.id; }
    }
    this.emit();
  }
  markProjectDirty(): void { const project = this.tabs.find((tab): tab is ProjectTab => tab.kind === 'project' && tab.projectId === this.activeProjectId); if (project && !project.isDirty) { project.isDirty = true; this.emit(); } }
  markProjectSaved(title?: string): void { this.markProjectSavedFor(this.activeProjectId, title); }
  markProjectSavedFor(projectId: string, title?: string): void { const project = this.tabs.find((tab): tab is ProjectTab => tab.kind === 'project' && tab.projectId === projectId); if (project && (project.isDirty || title)) { project.isDirty = false; if (title) project.title = title; this.emit(); } }
  updatePreferences(patch: Partial<WorkspacePreferences>): void {
    this.preferences = { ...this.preferences, ...patch };
    try { localStorage.setItem('webplot.workspace.preferences', JSON.stringify(this.preferences)); } catch { /* Preferences remain active for this session. */ }
    this.emit();
  }
}
