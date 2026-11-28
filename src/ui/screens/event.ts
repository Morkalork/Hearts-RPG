import { EVENTS, EventId } from '../../content/events';
import { eventOptionAvailable, resolveEvent } from '../../run';
import { h } from '../dom';
import type { App } from '../app';
import { runHeader, screen } from './common';

export function renderEvent(app: App): HTMLElement {
  const run = app.run;
  if (run === null) {
    return h('div', {});
  }
  if (run.pendingEvent === null) {
    return screen(
      'event-screen',
      runHeader(app, run),
      h('div', { class: 'panel event-panel' },
        h('p', { class: 'event-result' }, app.eventMessage ?? ''),
        h('div', { class: 'actions' }, h('button', {
          class: 'primary',
          onclick: () => {
            app.eventMessage = null;
            app.render();
          },
        }, 'Continue')),
      ),
    );
  }
  const event = EVENTS[run.pendingEvent as EventId];
  return screen(
    'event-screen',
    runHeader(app, run),
    h('div', { class: 'panel event-panel' },
      h('div', { class: 'event-icon' }, event.icon),
      h('h2', {}, event.title),
      h('p', { class: 'event-text' }, event.text),
      h('div', { class: 'event-options' }, event.options.map((option) => h('button', {
        class: 'event-option',
        disabled: !eventOptionAvailable(run, option.id),
        onclick: () => {
          const result = resolveEvent(run, option.id);
          app.eventMessage = result.message;
          app.setRun(result.run);
        },
      }, h('strong', {}, option.label), h('span', {}, option.detail)))),
    ),
  );
}
