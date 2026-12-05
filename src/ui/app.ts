import { RunState, canRest, createRun, findNode, needsTable } from '../run';
import { h, storageGet, storageSet } from './dom';
import { Settings, loadSettings, saveSettings } from './settings';
import { TableController } from './screens/table';
import { renderTitle } from './screens/title';
import { renderMap } from './screens/map';
import { renderReward } from './screens/reward';
import { renderShop } from './screens/shop';
import { renderRest } from './screens/rest';
import { renderEvent } from './screens/event';
import { renderEnd } from './screens/end';

const SAVE_KEY = 'hearts-rpg-run';
const TABLE_SAVE_KEY = 'hearts-rpg-table';

export type ScreenName = 'title' | 'map' | 'table' | 'reward' | 'shop' | 'rest' | 'event' | 'end';

export class App {
  readonly root: HTMLElement;
  run: RunState | null = null;
  table: TableController | null = null;
  /** Result text of a resolved event, shown until the player continues. */
  eventMessage: string | null = null;
  settings: Settings;
  private modal: HTMLElement | null = null;
  private onTitle = true;

  constructor(root: HTMLElement) {
    this.root = root;
    this.settings = loadSettings();
  }

  // -------------------------------------------------------------------------
  // Saving
  // -------------------------------------------------------------------------

  savedRun(): RunState | null {
    const raw = storageGet(SAVE_KEY);
    if (raw === null) {
      return null;
    }
    try {
      const run = JSON.parse(raw) as RunState;
      if (run.version !== 1 || run.status !== 'active') {
        return null;
      }
      return run;
    } catch {
      return null;
    }
  }

  private save(): void {
    if (this.run === null || this.run.status !== 'active') {
      storageSet(SAVE_KEY, null);
      storageSet(TABLE_SAVE_KEY, null);
      return;
    }
    storageSet(SAVE_KEY, JSON.stringify(this.run));
  }

  /** The table in progress, saved separately because it changes with every card. */
  savedTable(): unknown {
    const raw = storageGet(TABLE_SAVE_KEY);
    if (raw === null) {
      return null;
    }
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      return null;
    }
  }

  saveTable(table: object | null): void {
    storageSet(TABLE_SAVE_KEY, table === null ? null : JSON.stringify(table));
  }

  updateSettings(patch: Partial<Settings>): void {
    this.settings = { ...this.settings, ...patch };
    saveSettings(this.settings);
    this.render();
  }

  // -------------------------------------------------------------------------
  // Flow
  // -------------------------------------------------------------------------

  newRun(seed?: number): void {
    const actual = seed ?? Math.floor(Math.random() * 1_000_000_000);
    this.table = null;
    this.saveTable(null);
    this.eventMessage = null;
    this.onTitle = false;
    this.setRun(createRun(actual));
  }

  continueRun(): void {
    const saved = this.savedRun();
    if (saved === null) {
      return;
    }
    this.onTitle = false;
    this.setRun(saved);
  }

  toTitle(): void {
    this.onTitle = true;
    this.table = null;
    this.render();
  }

  setRun(run: RunState): void {
    this.run = run;
    this.save();
    this.render();
  }

  screen(): ScreenName {
    const run = this.run;
    if (this.onTitle || run === null) {
      return 'title';
    }
    if (run.status !== 'active') {
      return 'end';
    }
    if (this.table !== null) {
      return 'table';
    }
    if (run.pendingReward !== null) {
      return 'reward';
    }
    if (run.pendingEvent !== null || this.eventMessage !== null) {
      return 'event';
    }
    if (needsTable(run)) {
      return 'table';
    }
    if (run.currentNode !== null && !run.cleared.includes(run.currentNode)) {
      const node = findNode(run.map, run.currentNode);
      if (node.type === 'shop' && run.shop !== null) {
        return 'shop';
      }
      if (node.type === 'rest' && canRest(run)) {
        return 'rest';
      }
    }
    return 'map';
  }

  /** Marks the current node as finished without using it (leave shop, skip rest). */
  leaveNode(): void {
    if (this.run === null || this.run.currentNode === null) {
      return;
    }
    const run = structuredClone(this.run);
    if (run.currentNode !== null && !run.cleared.includes(run.currentNode)) {
      run.cleared.push(run.currentNode);
    }
    run.shop = null;
    this.setRun(run);
  }

  showModal(content: HTMLElement): void {
    this.modal = h('div', { class: 'modal-backdrop' }, h('div', { class: 'modal' }, content));
    this.render();
  }

  closeModal(): void {
    this.modal = null;
    this.render();
  }

  render(): void {
    const screen = this.screen();
    let view: HTMLElement;
    switch (screen) {
      case 'title': {
        view = renderTitle(this);
        break;
      }
      case 'map': {
        view = renderMap(this);
        break;
      }
      case 'table': {
        if (this.table === null && this.run !== null && this.run.currentNode !== null) {
          this.table = new TableController(this, this.run, this.run.currentNode);
        }
        if (this.table === null) {
          view = renderMap(this);
        } else {
          view = this.table.render();
        }
        break;
      }
      case 'reward': {
        view = renderReward(this);
        break;
      }
      case 'shop': {
        view = renderShop(this);
        break;
      }
      case 'rest': {
        view = renderRest(this);
        break;
      }
      case 'event': {
        view = renderEvent(this);
        break;
      }
      case 'end': {
        view = renderEnd(this);
        break;
      }
    }
    this.root.replaceChildren(view);
    if (this.modal !== null) {
      this.root.appendChild(this.modal);
    }
    if (screen === 'table' && this.table !== null) {
      this.table.afterRender();
    }
  }
}
