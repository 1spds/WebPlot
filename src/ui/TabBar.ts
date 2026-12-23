import { ProjectStore } from '../core/ProjectStore';

export class TabBar {
  private container: HTMLElement;
  private store: ProjectStore;
  private onActivateProject: () => void;

  constructor(options: { container: HTMLElement; store: ProjectStore; onActivateProject?: () => void }) {
    this.container = options.container;
    this.store = options.store;
    this.onActivateProject = options.onActivateProject ?? (() => undefined);

    this.render();
    this.store.subscribe((reason) => {
      if (reason === 'project') {
        this.render();
      }
    });
  }

  private render(): void {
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

    const addBookBtn = document.createElement('button');
    addBookBtn.type = 'button';
    addBookBtn.className = 'tab-add-btn';
    addBookBtn.textContent = '+';
    addBookBtn.title = 'Create a new Workbook';
    addBookBtn.addEventListener('click', () => {
      this.store.dispatch({ type: 'ADD_BOOK' });
    });
    this.container.appendChild(addBookBtn);
  }
}
