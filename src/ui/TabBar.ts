import { ProjectStore } from '../core/ProjectStore';

export class TabBar {
  private container: HTMLElement;
  private store: ProjectStore;
  private onActivateProject: () => void;
  private onToggleSplitView: () => void;
  private getSplitViewActive: () => boolean;

  constructor(options: { container: HTMLElement; store: ProjectStore; onActivateProject?: () => void; onToggleSplitView?: () => void; getSplitViewActive?: () => boolean }) {
    this.container = options.container;
    this.store = options.store;
    this.onActivateProject = options.onActivateProject ?? (() => undefined);
    this.onToggleSplitView = options.onToggleSplitView ?? (() => undefined);
    this.getSplitViewActive = options.getSplitViewActive ?? (() => false);

    this.render();
    this.store.subscribe((reason) => {
      if (reason === 'project') {
        this.render();
      }
    });
  }

  public render(): void {
    const tabs = this.store.getTabs();
    const activeTabId = this.store.getActiveTabId();

    this.container.innerHTML = '';
    this.container.className = 'tab-bar';

    for (const tab of tabs) {
      const tabEl = document.createElement('div');
      tabEl.className = 'doc-tab';
      if (tab.id === activeTabId) tabEl.classList.add('active');

      const kindTag = document.createElement('span');
      kindTag.className = 'tab-kind-tag';
      kindTag.textContent = tab.kind === 'book' ? '[W]' : '[G]';

      const titleSpan = document.createElement('span');
      titleSpan.textContent = tab.title;
      titleSpan.title = 'Click to switch • Double-click to rename';

      tabEl.append(kindTag, titleSpan);

      tabEl.addEventListener('click', () => {
        this.onActivateProject();
        this.store.setActiveTab(tab.id);
      });

      tabEl.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        const nextName = window.prompt('Rename tab:', tab.title);
        if (nextName && nextName.trim()) {
          this.store.dispatch({
            type: 'RENAME_TAB',
            tabId: tab.id,
            title: nextName.trim(),
          });
        }
      });

      if (tabs.length > 1) {
        const closeBtn = document.createElement('span');
        closeBtn.className = 'tab-close-btn';
        closeBtn.textContent = '×';
        closeBtn.title = 'Close tab';
        closeBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.store.dispatch({ type: 'CLOSE_TAB', tabId: tab.id });
        });
        tabEl.appendChild(closeBtn);
      }

      this.container.appendChild(tabEl);
    }

    const active = this.store.getActiveTab();
    if (active?.kind === 'graph') {
      const splitButton = document.createElement('button');
      splitButton.type = 'button';
      splitButton.className = 'tab-view-btn';
      splitButton.textContent = this.getSplitViewActive() ? 'Graph + Book' : 'Split View';
      splitButton.title = 'Toggle a workbook pane beside this graph';
      splitButton.addEventListener('click', () => this.onToggleSplitView());
      this.container.appendChild(splitButton);
    }
  }
}
