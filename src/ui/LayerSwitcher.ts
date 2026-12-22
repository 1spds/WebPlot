import { ProjectStore } from '../core/ProjectStore';

export class LayerSwitcher {
  private container: HTMLElement;
  private store: ProjectStore;

  constructor(options: { container: HTMLElement; store: ProjectStore }) {
    this.container = options.container;
    this.store = options.store;

    this.render();
    this.store.subscribe((reason) => {
      if (reason === 'project' || reason === 'scene') {
        this.render();
      }
    });
  }

  public render(): void {
    const graph = this.store.getActiveGraph();
    if (!graph) {
      this.container.innerHTML = '';
      this.container.className = 'hidden';
      return;
    }

    this.container.innerHTML = '';
    this.container.className = 'layer-switcher';

    graph.layers.forEach((layer, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'layer-badge-btn';
      if (layer.id === graph.activeLayerId) {
        btn.classList.add('active');
      }
      btn.textContent = String(idx + 1);
      btn.title = layer.name ? `${layer.name} (${layer.id})` : `Layer ${idx + 1}`;
      btn.addEventListener('click', () => {
        this.store.setActiveLayer(layer.id);
      });
      this.container.appendChild(btn);
    });
  }
}
