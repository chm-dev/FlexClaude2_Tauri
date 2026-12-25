// FlexTerm research layout fixture — editor 2
import { createStore } from './store-2.js';

const state = {
  items: [],
  selected: null,
  revision: 0,
};

export function reducer(action) {
  switch (action.type) {
    case 'add': {
      const item = { id: state.items.length + 1, label: action.label ?? 'item', done: false };
      return { ...state, items: [...state.items, item], revision: state.revision + 1 };
    }
    case 'toggle': {
      return {
        ...state,
        items: state.items.map((it) => (it.id === action.id ? { ...it, done: !it.done } : it)),
        revision: state.revision + 1,
      };
    }
    case 'select':
      return { ...state, selected: action.id };
    default:
      return state;
  }
}

export function selectVisible(current, filter) {
  if (!filter) return current.items;
  return current.items.filter((it) => (filter === 'done' ? it.done : !it.done));
}

export const store = createStore(reducer, state);
