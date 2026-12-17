// F18: apply the context-menu trim by wrapping `MenuRegistry.getMenuItems`.
//
// Monaco 0.58.0 has no supported per-item context-menu control:
// `contextmenu: false` is all-or-nothing, and `MenuRegistry` is not part of
// the public `editor.api` surface. The least-fragile lever is the registry's
// `getMenuItems` — the menu service calls it on every menu build
// (menuService.js `createMenuActionGroups`), so filtering its result is
// additive and cannot corrupt editor state. The underlying commands and
// keybindings (F12, Shift+F12, …) are untouched; only the context-menu
// entries go.
//
// Deep import: the package exports map (`"./*.js" -> "./esm/vs/*.js"`) allows
// it, and it resolves to the same module instance the app's
// `import * as monaco from 'monaco-editor'` graph uses (ESM identity is per
// resolved file), so we patch the singleton the editor actually reads.
//
// Graceful degradation: if a future Monaco renames `getMenuItems` or changes
// the item shape, the guards below skip the patch (the menu simply stays
// untrimmed) instead of breaking the editor.
import { MenuRegistry } from 'monaco-editor/platform/actions/common/actions.js';
import { isTrimmedContextMenuItem } from './monacoContextMenuTrim.js';

if (typeof MenuRegistry.getMenuItems === 'function') {
  const originalGetMenuItems = MenuRegistry.getMenuItems;
  // `this` is preserved via .call so the original's `this._menuItems` lookup
  // keeps working no matter how the menu service invokes it.
  MenuRegistry.getMenuItems = function (id) {
    const items = originalGetMenuItems.call(this, id);
    // Guard: pass through anything that isn't the array shape we expect.
    if (!Array.isArray(items)) {
      return items;
    }
    // isTrimmedContextMenuItem returns false for every menu except
    // EditorContext / EditorContextPeek, so this is a no-op elsewhere.
    return items.filter((item) => !isTrimmedContextMenuItem(id, item));
  };
}