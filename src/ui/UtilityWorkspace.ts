import { UtilityPropsMap, WorkspaceStore } from '../core/WorkspaceStore';

const HELP: Record<string, string> = {
  'csv-import': 'Import CSV or TSV files from the File controls. The first row is treated as headers when detected; columns can be reassigned with the role buttons in the worksheet.',
  'curve-fitting': 'Select a graph and use Linear Fit or Nonlinear Fit. A range selection limits the fit to the selected X interval.',
  latex: 'Use $...$ math in graph titles, axis labels, and text annotations. KaTeX renders the expression in the plot and vector export.',
};

export class UtilityWorkspace {
  private host: HTMLElement;
  private workspace: WorkspaceStore;
  constructor(host: HTMLElement, workspace: WorkspaceStore) {
    this.host = host; this.workspace = workspace;
    workspace.subscribe(() => this.render()); this.render();
  }
  render(): void {
    const tab = this.workspace.getActiveTab();
    this.host.replaceChildren();
    if (!tab || tab.kind !== 'utility') { this.host.style.display = 'none'; return; }
    this.host.style.display = 'flex'; this.host.className = 'utility-workspace';
    const header = document.createElement('header'); header.className = 'utility-workspace-header';
    const title = document.createElement('h2'); title.textContent = tab.title;
    const close = document.createElement('button'); close.className = 'wb-btn'; close.textContent = 'Return to project'; close.onclick = () => this.workspace.closeUtility(tab.id);
    header.append(title, close); this.host.append(header);
    const tabs = document.createElement('nav'); tabs.className = 'utility-tabs';
    for (const item of this.workspace.getTabs()) { if (item.kind !== 'utility') continue; const b = document.createElement('button'); b.className = item.id === tab.id ? 'active' : ''; b.textContent = item.title; b.onclick = () => this.workspace.openUtility(item.utility, item.props); tabs.append(b); }
    this.host.append(tabs);
    const body = document.createElement('section'); body.className = 'utility-content'; this.host.append(body);
    if (tab.utility === 'settings') this.renderSettings(body);
    else if (tab.utility === 'help') this.renderHelp(body, (tab.props as UtilityPropsMap['help']).topic);
    else this.renderProfile(body);
  }
  private renderSettings(body: HTMLElement): void {
    body.innerHTML = '<h3>Workspace</h3><p>Adjust the workbench layout. Preferences are saved in this browser and stay outside project undo history.</p>';
    const pref = this.workspace.getPreferences();
    const inspector = document.createElement('label'); inspector.className = 'utility-setting'; inspector.textContent = 'Collapse property inspector ';
    const check = document.createElement('input'); check.type = 'checkbox'; check.checked = pref.inspectorCollapsed; check.onchange = () => this.workspace.updatePreferences({ inspectorCollapsed: check.checked }); inspector.append(check); body.append(inspector);
    const toolbar = document.createElement('label'); toolbar.className = 'utility-setting'; toolbar.textContent = 'Collapse left toolbar ';
    const tool = document.createElement('input'); tool.type = 'checkbox'; tool.checked = pref.toolbarCollapsed; tool.onchange = () => this.workspace.updatePreferences({ toolbarCollapsed: tool.checked }); toolbar.append(tool); body.append(toolbar);
    const width = document.createElement('label'); width.className = 'utility-setting'; width.textContent = `Inspector width: ${pref.panelWidth}px `;
    const slider = document.createElement('input'); slider.type = 'range'; slider.min = '220'; slider.max = '380'; slider.step = '10'; slider.value = String(pref.panelWidth);
    slider.oninput = () => { width.firstChild!.textContent = `Inspector width: ${slider.value}px `; };
    slider.onchange = () => this.workspace.updatePreferences({ panelWidth: Number(slider.value) }); width.append(slider); body.append(width);
    body.insertAdjacentHTML('beforeend', '<h3>Keyboard shortcuts</h3><p>Undo: Ctrl/Cmd+Z · Redo: Ctrl/Cmd+Shift+Z or Ctrl/Cmd+Y · Rescale: Ctrl/Cmd+R · Select tool: Esc</p>');
  }
  private renderHelp(body: HTMLElement, topic?: string): void {
    body.innerHTML = '<h3>WebPlot help</h3><p>Choose a topic for practical guidance.</p>';
    for (const [key, label] of [['csv-import', 'Import data'], ['curve-fitting', 'Curve fitting'], ['latex', 'LaTeX annotations']]) {
      const button = document.createElement('button'); button.className = 'wb-btn'; button.textContent = label;
      button.onclick = () => this.workspace.openUtility('help', { topic: key as 'csv-import' | 'curve-fitting' | 'latex' }); body.append(button);
    }
    const note = document.createElement('p'); note.className = 'utility-help-note'; note.textContent = (topic && HELP[topic]) || 'Choose a topic above.'; body.append(note);
  }
  private renderProfile(body: HTMLElement): void { body.innerHTML = '<h3>Local workspace</h3><p>WebPlot currently stores project files on your device. Cloud sync and account sign-in are not configured.</p>'; }
}
